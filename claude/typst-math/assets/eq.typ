// Renders sys.inputs.eq as display math, padded to a whole number of terminal cells
// (cw x ch points) so the terminal can scale it into its box without distortion.
#set page(width: auto, height: auto, margin: 0pt, fill: none)
#set text(fill: rgb(sys.inputs.color))
#let cw = float(sys.inputs.cw) * 1pt
#let ch = float(sys.inputs.ch) * 1pt
#let body = math.equation(block: true, eval(sys.inputs.eq, mode: "math"))
#context {
  let s = measure(body)
  let w = calc.ceil((s.width + cw) / cw) * cw
  let h = calc.ceil((s.height + ch * 0.5) / ch) * ch
  box(width: w, height: h, align(center + horizon, body))
}
