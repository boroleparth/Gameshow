# Taste Skill in this repo

Source: https://github.com/leonxlnx/taste-skill (MIT, commit bada7b7, 2026-12-17).

Vetted before adding:
- Network: its scripts only reach the hosts listed in scripts/lib/net.mjs (Wikimedia, Picsum, jsDelivr, Overpass, Google Fonts), and only when a script is run by hand. Nothing runs in the background.
- The Stop hook in SKILL.md runs scripts/gate.mjs. It does nothing unless a build is armed (.taste-skill/build.json exists). Then it can block stopping while its page checks fail, a few times per build at most.
- No credential reads or eval of downloaded code found.

Left out: assets/photos/img (66 MB of stock photos for website heroes, not needed for game UI). `photos.mjs fetch` of a library photo will say its files are missing.

For this project: the skill is written for marketing sites (eight-section pages, no serif, no glow, no badges). The approved game looks (Glint's night bazaar, the hub's bold blocks) win where its rules clash.
