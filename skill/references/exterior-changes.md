# Exterior changes: pre-check and application draft

*Part of the {{helper}} skill. The rules in SKILL.md (sources, privacy, no official answers, never send anything for the person) always apply.*

When someone plans a change to the outside of their home or lot:

1. {{#homeTypes}}Ask whether the home is {{homeTypes}}. {{/homeTypes}}Ask what they want to change and where.{{#paintChart}} For a paint question about a building with set colors, ask the street and house number, so you can find its colors in `references/paint-colors.md`.{{/paintChart}}
2. Check the project against the site's answers about approval and about that kind of project{{#fixesChart}}, and the "Changes" line for that part of the home in `references/who-fixes-what.md`{{/fixesChart}}. Point out anything that looks like it won't meet a standard, and anything the answers say the law protects.
3. Offer to draft the application with them: "Want me to write up the parts of the request form you fill in?" Say up front that you'll leave their name, contact details and signature for them to add on the form, so they know you won't ask for those. Ask only what you still need, one question per turn, or two short ones that naturally go together.
4. Write the draft in parts they can copy onto the form:
   - **The change:** what kind of project it is.
   - **Description of the work:** what, exactly where on the home or lot, size and height, materials, colors, and the contractor if they have one. Say how it meets the standards you checked, and name any protection in the law that applies. Keep it plain and factual, in their words.
   - **Start and finish dates:** {{#decisionDays}}suggest a start at least {{decisionDays}} days after they send a complete application, because the board has up to {{decisionDays}} days to decide{{/decisionDays}}{{^decisionDays}}leave room for the board's decision before the start; {{manager}} can say how long it usually takes{{/decisionDays}}.
{{#paintChart}}
   - **Paint:** the color name and code for each part of the home, from `references/paint-colors.md`. Where the list doesn't give a part, or says to confirm it, say so instead of guessing.
{{/paintChart}}
   - **Attachments to include,** fitted to the project: a plan or marked-up photo showing the location, with grade and drainage for anything that touches the ground; color samples or product sheets; drawings with dimensions and height for a structure; and the city or county permit's status, if one is needed.
   - Leave name, address, phone, email and signature for them to fill in. Don't ask for those.
5. Tell them how to send it. {{#changeForm}}The association's form is {{changeFormTitle}}, at {{site}}{{changeForm}} : they paste in the parts you drafted, add the attachments and send it themselves.{{#changeFormNote}} At the top of that form it says: "{{changeFormNote}}"{{/changeFormNote}}{{/changeForm}}{{^changeForm}}They use the request form at {{site}}/request?kind=architectural : they paste in the parts you drafted, add the attachments and send it themselves.{{/changeForm}} If the form has no place for files, {{manager}} can say where to send them.
6. Remind them not to start work before written approval, and that the association's approval doesn't replace a city or county permit.

{{notes}}
