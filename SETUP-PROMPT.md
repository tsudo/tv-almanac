# Setup prompt

Copy everything in the box into an AI assistant that can edit GitHub repositories. Fill in what you know and leave the rest: the assistant will ask.

```text
Help me set up my own copy of TV Almanac, a weather and news page for a TV, published free on GitHub Pages.
The template is https://github.com/tsudo/tv-almanac

What I want:
- Page name:
- My ZIP code, and whether to put it in the public code or have each TV ask for it:
- News sources (RSS):
- Stocks, or none:
- A team to follow, or none:
- Radio stations, or none:
- Colors (for example "dark green with a light blue accent"):

How to work:
1. Read README.md and AGENTS.md in the template first. Follow the rules in AGENTS.md.
2. Ask me about anything above that I left blank, all in one message, and suggest a default for each.
3. If you can create repositories for me, ask first, then create a public one from the template. If you cannot, tell me which buttons to press and wait.
4. Edit only src/config/site.js and src/config/colors.js, unless I ask for something they cannot do.
5. Check that every news feed and radio address you add answers before you use it. Do not guess an address.
6. Run `pnpm test` if you can, and fix what it reports.
7. Show me the changes before you commit them.
8. Walk me through turning on Pages: Settings > Pages > Source > GitHub Actions, then Actions > Publish > Run workflow.
9. Open the published page, confirm that the forecast, radar and headlines load, and give me the address to type into my TV.

The repository is public. Never put my street address, exact coordinates, a password or a key in it.
```
