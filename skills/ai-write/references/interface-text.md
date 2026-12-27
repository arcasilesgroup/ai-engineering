# Interface text

Read this only when the work is text on a screen: a button, a label, an error
message, an empty state, a tooltip or a hint. Documentation has its own
standard in `references/documentation-writer.md`.

## The five rules

1. **Delete text a person can act without.** If removing a sentence leaves the
   action and the result clear, cut it. Cut over-explanation first, then
   sublabels under fields that already say what they hold.
2. **Use customer words, one name per thing.** Say what the person sees and
   does, in their language. Keep one term for one concept on every screen,
   label, message and control. Keep code names, file paths, ticket numbers and
   internal process words off the screen.
3. **Put secondary help in a tooltip.** Move background and "how it works"
   detail into a tooltip beside the control it explains. Keep visible what a
   person needs to act: the next step, the format, the consequence and how to
   fix an error. An error names the field or step, what is wrong and the fix.
4. **Write plain, literal words.** Say the fact, the action and the result. No
   slogan headings, no cute turns of phrase and no "X, not Y" contrasts.
5. **Name the exact action on a button.** Write "Create company", "Send
   request" or "Delete draft". Do not use a bare "Submit", "Save", "Confirm"
   or "OK" when the button does something more specific.

## Two more rules

- **An empty state says what the person will get.** Say what appears here once
  there is something, and how to add it when they can. "Nothing here" alone
  leaves the person at a dead end.
- **Never invent a number.** No made-up counts, percentages, durations,
  ratings or testimonials. Use only numbers the product can show or measure;
  without one, say the fact in words.

## Arcasiles words

For names in Arcasiles interfaces, use the brand glossary in the
`tono-y-estilo` brand document, in Spanish and English. It holds the one name
for each concept, so this file repeats none of them.

## Source

Rules adapted, in our own words, from gwevans/skills (MIT) and heydamir/unslop
(CC BY 4.0).
