// Force Paste: types the text on the clipboard into the frontmost app as
// keystrokes, for fields that refuse a paste (confirming a bank account
// number, for example).
//
// Launch it (from Raycast, Spotlight or a hotkey) while the field has focus.
// It types the text and quits. It needs Accessibility permission (System
// Settings > Privacy & Security > Accessibility) to send keystrokes; the
// first launch asks for it.
//
// Each character is sent with the key code that types it on the current
// keyboard layout, plus the character itself, so pages that check key codes
// (fields that accept only digits, for example) accept it. A character the
// layout can't type with one key press (an emoji, or an accented letter that
// needs a dead key) is sent as Unicode text alone.
//
// A native remake of https://github.com/EugeneDae/Force-Paste, an AppleScript
// applet that needs Rosetta on Apple silicon.
//
// `force-paste --dry-run < file` prints the keystrokes it would send for the
// text on stdin, and sends nothing.

import AppKit
import ApplicationServices
import AudioToolbox
import Carbon.HIToolbox

/// Pause after launch, so the field you were in has focus again.
let settleDelay: useconds_t = 250_000
/// How long each key is held down, and the pause before the next key.
let keyHold: useconds_t = 8_000
let keyGap: useconds_t = 12_000
/// The longest text it will type; a longer clipboard is more likely a mistake.
let maxCharacters = 2_000
/// How long to wait for the keys of the shortcut that launched it to be let go.
let modifierWait: TimeInterval = 3

let modifierFlags: CGEventFlags = [.maskCommand, .maskControl, .maskAlternate, .maskShift]

func modifiersHeld() -> Bool {
    !CGEventSource.flagsState(.hidSystemState).intersection(modifierFlags).isEmpty
}

func beep() {
    let done = DispatchSemaphore(value: 0)
    AudioServicesPlayAlertSoundWithCompletion(kSystemSoundID_UserPreferredAlert) { done.signal() }
    _ = done.wait(timeout: .now() + 2)
}

func fail() -> Never {
    beep()
    exit(1)
}

// MARK: - Keyboard layout

/// One key press: a key code, the modifiers held with it, and the text it types.
struct Stroke {
    var keyCode: CGKeyCode
    var flags: CGEventFlags = []
    var text: [UniChar]
}

/// Keypad keys type digits and operators too; prefer the main keyboard's.
let keypadKeys: Set<Int> = [
    kVK_ANSI_KeypadDecimal, kVK_ANSI_KeypadMultiply, kVK_ANSI_KeypadPlus,
    kVK_ANSI_KeypadClear, kVK_ANSI_KeypadDivide, kVK_ANSI_KeypadEnter,
    kVK_ANSI_KeypadMinus, kVK_ANSI_KeypadEquals, kVK_ANSI_Keypad0,
    kVK_ANSI_Keypad1, kVK_ANSI_Keypad2, kVK_ANSI_Keypad3, kVK_ANSI_Keypad4,
    kVK_ANSI_Keypad5, kVK_ANSI_Keypad6, kVK_ANSI_Keypad7, kVK_ANSI_Keypad8,
    kVK_ANSI_Keypad9,
]

func currentLayoutData() -> Data? {
    // An input method (Japanese, say) has no layout data of its own; it types
    // through the ASCII-capable layout under it.
    for copySource in [TISCopyCurrentKeyboardLayoutInputSource, TISCopyCurrentASCIICapableKeyboardLayoutInputSource] {
        guard let source = copySource()?.takeRetainedValue(),
              let raw = TISGetInputSourceProperty(source, kTISPropertyUnicodeKeyLayoutData)
        else { continue }
        return Unmanaged<CFData>.fromOpaque(raw).takeUnretainedValue() as Data
    }
    return nil
}

/// Each character the current layout types with one key press, alone or with
/// Shift, Option or both, mapped to that key press.
func layoutKeys() -> [Character: (CGKeyCode, CGEventFlags)] {
    guard let data = currentLayoutData() else { return [:] }
    // UCKeyTranslate takes Carbon modifier bits shifted right by 8.
    let modifierCombinations: [(UInt32, CGEventFlags)] = [
        (0, []),
        (UInt32(shiftKey >> 8), .maskShift),
        (UInt32(optionKey >> 8), .maskAlternate),
        (UInt32((shiftKey | optionKey) >> 8), [.maskShift, .maskAlternate]),
    ]
    let unprintable: Set<Unicode.GeneralCategory> = [.control, .format, .privateUse]
    var keys: [Character: (CGKeyCode, CGEventFlags)] = [:]
    data.withUnsafeBytes { bytes in
        let layout = bytes.baseAddress!.assumingMemoryBound(to: UCKeyboardLayout.self)
        for (modifierState, flags) in modifierCombinations {
            for keyCode in 0..<128 where !keypadKeys.contains(keyCode) {
                var deadKeyState: UInt32 = 0
                var chars = [UniChar](repeating: 0, count: 4)
                var length = 0
                let status = UCKeyTranslate(
                    layout, UInt16(keyCode), UInt16(kUCKeyActionDown), modifierState,
                    UInt32(LMGetKbdType()), 0, &deadKeyState, chars.count, &length, &chars)
                // A dead key types nothing by itself; it changes the next key.
                guard status == noErr, length > 0, deadKeyState == 0 else { continue }
                let string = String(utf16CodeUnits: chars, count: length)
                guard string.count == 1, let char = string.first, keys[char] == nil,
                      char.unicodeScalars.allSatisfy({ !unprintable.contains($0.properties.generalCategory) })
                else { continue }
                keys[char] = (CGKeyCode(keyCode), flags)
            }
        }
    }
    return keys
}

/// The key presses that type `text` on the current layout.
func strokes(for text: String) -> [Stroke] {
    let keys = layoutKeys()
    return text.flatMap { char -> [Stroke] in
        if char.isNewline { return [Stroke(keyCode: CGKeyCode(kVK_Return), text: [0x0D])] }
        if char == "\t" { return [Stroke(keyCode: CGKeyCode(kVK_Tab), text: [0x09])] }
        let utf16 = Array(String(char).utf16)
        if let (keyCode, flags) = keys[char] {
            return [Stroke(keyCode: keyCode, flags: flags, text: utf16)]
        }
        // An event carries at most 20 UTF-16 units of text.
        return stride(from: 0, to: utf16.count, by: 20).map {
            Stroke(keyCode: 0, text: Array(utf16[$0..<min($0 + 20, utf16.count)]))
        }
    }
}

// MARK: - Typing

let eventSource = CGEventSource(stateID: .privateState)

func send(_ stroke: Stroke) {
    for keyDown in [true, false] {
        guard let event = CGEvent(keyboardEventSource: eventSource, virtualKey: stroke.keyCode, keyDown: keyDown)
        else { fail() }
        event.flags = stroke.flags
        event.keyboardSetUnicodeString(stringLength: stroke.text.count, unicodeString: stroke.text)
        event.post(tap: .cghidEventTap)
        usleep(keyDown ? keyHold : keyGap)
    }
}

// MARK: - Main

let dryRun = CommandLine.arguments.contains("--dry-run")

var text: String
if dryRun {
    text = String(decoding: FileHandle.standardInput.readDataToEndOfFile(), as: UTF8.self)
} else {
    // Shows the system's request for Accessibility permission the first time.
    guard AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt": true] as CFDictionary) else { exit(1) }
    guard let clipboard = NSPasteboard.general.string(forType: .string) else { fail() }
    text = clipboard
}

// A trailing newline would press Return and submit the form.
while text.last?.isNewline == true { text.removeLast() }
guard !text.isEmpty, text.count <= maxCharacters else { fail() }

let plan = strokes(for: text)

if dryRun {
    for stroke in plan {
        let shown = String(utf16CodeUnits: stroke.text, count: stroke.text.count).debugDescription
        var modifiers: [String] = []
        if stroke.flags.contains(.maskShift) { modifiers.append("shift") }
        if stroke.flags.contains(.maskAlternate) { modifiers.append("option") }
        print("\(shown)\tkey \(stroke.keyCode)\t\(modifiers.joined(separator: "+"))")
    }
    exit(0)
}

usleep(settleDelay)

// Typed while Command or Control is down, a character becomes a shortcut.
let deadline = Date().addingTimeInterval(modifierWait)
while modifiersHeld() {
    guard Date() < deadline else { fail() }
    usleep(20_000)
}

for stroke in plan {
    if modifiersHeld() { fail() }  // a modifier pressed midway: stop
    send(stroke)
}
