# Pipe

Your games from GOG, Steam and itch.io in one place, with one page per game: [pipe.fkn.app](https://pipe.fkn.app). Pipe runs on the
[FKN platform](https://fkn.app), which carries its requests and keeps your sign-ins, so Pipe has no server of its own.

- **One entry per game.** A game that several stores have is one page with one row for each store: price, version, size, rating and files.
  When Pipe is wrong, **Separate** and **Join with** put it right.
- **Your library.** Connect a store in Settings and the games you own there stand in the Library, together with the ones you follow.
- **The same on every device.** With your FKN account connected, what you follow, hide, join and separate goes with you, and so do the
  stores you connected. Your browser encrypts it first.
- **Browse and search all stores at once**, by popularity, price, system and genre.
- **Get it from there.** Pipe opens GOG's own downloads, downloads the files of itch.io, plays the browser games of itch.io in the page, and
  starts Steam's games through Steam. The search and the pages of itch.io open in your own browser, which needs FKN's extension.
- **No API keys, no account at Pipe, no analytics.**

## Run it

Node 24 or later.

```sh
npm ci
npm run dev            # http://localhost:4630, with the real stores
npm run check          # types, lint, unit tests, build
npx playwright install chromium   # once, for the next one
npm run test:browser   # the built app against made-up stores
```

## How it is built

- `src/page/` is the page, in Preact. It asks one Web Worker in GraphQL and gets a live answer to each question.
- `src/worker/` holds the schema (`schema.gql`), every entry the stores gave, and the rules by which entries become one game
  (`identity.ts`, `clusters.ts`), measured on 1348 pairs of entries in `tests/fixtures/`.
- `src/sources/` has one folder for each store. A source is an object of the type in `types.ts`: how to list, search and open a game there,
  who is signed in, what they own, and where a file is.
- `fanout/` asks many places at once and shows each answer as it comes. Nothing in it knows about games.
- `npm run build` writes the website to `build/`, and in it `package.js`, the script by which fkn.app starts Pipe as a package.

Two tables come from scripts, to be run again now and then: `npm run known-ids` (which pages of the stores are one game, from Wikidata and
`scripts/known-ids-fixes.tsv`) and `npm run gog-packs` (which packs at GOG are one single game).

## License

MIT. The font is Montserrat, under the Open Font License, and Simple Icons drew the marks of the stores. Those marks belong to GOG, Steam and
itch.io, and Pipe is not part of any of them. `tests/fixtures/` holds answers of the stores, cut down, with descriptions made up for the tests.
