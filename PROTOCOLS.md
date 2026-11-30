# Reztoration protocols

These rules come before "as much information as possible". Every agent and every import follows them.

1. **The nation speaks first.** A nation's own website, culture department, museum, language program and historic preservation office go at the top of its page, ahead of any outside archive.
2. **Sacred stays out.** Anything marked sacred, ceremonial, restricted, seasonal, gender-restricted or community-only is not loaded, even where an archive has made it public. The collection is noted as restricted so the page can point people to the community's own process.
3. **Labels are kept exactly.** Rights statements and Local Contexts Traditional Knowledge (TK) and Biocultural (BC) labels are recorded as the source gives them. A license is never invented; unknown is written as unknown.
4. **Links, not copies.** Photos, audio and documents stay with the institution that holds them. The map stores the link, the thumbnail link and the rights text.
5. **Public and polite only.** No logins, no paywalls, no getting around robots.txt or access requests, about one request a second per site.
6. **Plant medicine is a historical record.** Shown with its citation, never as advice, never with doses added.
7. **Correction and removal on request.** If someone from a nation says a thing is wrong or should not be shown, it comes out first and gets discussed after.
8. **Outlines are approximate.** Territory outlines (Native Land Digital) overlap and are a starting point, not a legal boundary. Their terms of use apply; see data/research/nativeland-terms.md.

Grounding: the CARE Principles for Indigenous Data Governance (Collective benefit, Authority to control, Responsibility, Ethics) and Local Contexts (localcontexts.org).

## Treaties

9. **"Broken" needs a finding, not an opinion.** A treaty is shown as broken only when at least one breach is documented by a court ruling, the Indian Claims Commission or Court of Claims, an Act of Congress or executive action that took or overrode what the treaty secured, or the US government's own admission, each with a source the researcher actually opened. A nation's own statement is shown, attributed to the nation, and marks the treaty "contested" until a finding is found. Signed treaties the Senate never ratified are shown as "never ratified"; where the United States took the land anyway and a court, claims commission, Act of Congress or the government documents that taking, the treaty is shown as broken and still labelled never ratified (Jordan, 2026-11-08). An executive order that shrinks or revokes a reservation set up by executive order is not, by itself, a breach; it needs one of those findings (Jordan, 2026-11-08). Nothing is ever labelled "honored"; a treaty with no documented breach is "no breach found yet".
10. **The nation's account sits beside the government's.** Where a nation has published its own history of a treaty, it is linked first on the treaty card.
11. **Cession areas are Royce's 1899 survey** as digitised by the US Forest Service (public domain). They are the government's record of what was taken, not the nation's.

15. **The plain summary adds nothing.** Each treaty on the Broken Treaties view carries three short lines, Promised, What happened and Today, in everyday words (45 words at most each). They are written only from that treaty's own audited findings file: no fact, figure, date or claim that is not already in its promises, breaches, compensation, today or nationVoice. Where the record is uncertain, the summary says so. The full record, with every source, is one click away.

## Native businesses

12. **Native ownership must be stated by someone credible.** A business is listed only when its Native or tribal ownership is stated by the Indian Arts and Crafts Board Source Directory, a tribe's own list of its enterprises, a certifying or member body (Intertribal Agriculture Council, AIHEC, a Native CDFI network, NCAIED and similar), or the business itself naming the nation it belongs to. The basis is recorded on every listing.
13. **Business places only.** Storefronts, offices and farms open to the public get an address; a person working from home is placed at their town, never their street. No personal phone numbers or emails beyond what the business publishes for customers.
14. **Closed businesses come off.** Every listing carries the date it was last checked.

## Making it right

16. **The nation's ask comes first, and only in its own voice.** "How to make it right" opens with what the nation has itself asked for: its government, elected leaders, resolutions, official publications, testimony or lawsuits, with a source that was opened. Not activists who do not speak for the nation, not journalists' views, not outside groups, not an AI. An ask is never widened beyond what was asked. Where none has been found, the page says so and says nothing on the nation's behalf (Jordan, 2026-11-27). Checked by lib/asks.mjs; found by the nation-asks-finder agent.
17. **The remedies are general and real.** Below the nation's asks sits a fixed list of ways treaties have actually been made right (data/research/remedies.json), each with real examples and sources. They describe what has been done before, not what any nation wants.

## Signatures

18. **A signature is a person's own, and stays theirs.** Signing is open only on treaties with a documented wrong. A signer gives a name and a town, and an email only if they choose. The page shows a first name, a last initial and a town. When a treaty's list reaches 1,000 names it is sent (names and towns, never emails) to the bodies of the United States government that can make it right, listed in data/research/government-bodies.json, with a copy to the nations tied to the treaty (Jordan, 2026-11-30; before that the list was only offered to the nation). Jordan approves each sending; nothing goes out by itself. The letter says the signers speak for themselves and not for any nation, and repeats what the nation has itself asked for, with sources (rule 16). Emails are used only for the updates a signer asked for and are never shared. A signer can take their signature back. Signatures live outside the code (data/signatures locally, /var/lib/reztoration on the server) and never go into git.

## Telling us

19. **Anyone can say a thing is wrong, and it is read by a person.** Every page has a "Tell us" form: something is wrong, something should not be shown, what my nation asks for, or something else. A name and an email are optional. Messages are never shown on the site and never shared; they sit beside the signatures, outside the code and never in git (lib/messages.mjs, read with scripts/messages.mjs). A "should not be shown" or "wrong" message from someone of that nation is acted on under rule 7: the thing comes out first and is discussed after. What a nation asks for still goes on the page only with a public source in the nation's own voice (rule 16).

## Relevance

20. **A name match is not proof.** Everything in the Library was first found by a nation's name, and names are shared: a neo-Nazi group took the name of the Blood Tribe, towns and rivers carry nations' names, "Dave" and "Sovereign" were searched as if they were nations. So every item is read by a reviewer before it is shown. Items from open piles anyone can upload to (the Internet Archive, OpenAlex, open journals) are hidden unless listed as approved; items from museums and libraries are shown unless struck out (data/research/media-review.json, lib/review.mjs). Left out: hate, name-only matches, things not about Native people, the wrong nation, conspiracy and pseudo-history, preaching, stereotype fiction, ceremony and remains, slurs in a title. When in doubt it is left out. Wikipedia intros that describe a town, a person or another people are struck in data/research/profiles-rejected.json. New harvests show nothing until reviewed.

