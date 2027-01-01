import { HOSTS } from '../hosts.ts'
import { Outward } from '../parts/outward.tsx'
import { useTitle } from '../title.ts'

export const Privacy = () => {
  useTitle('Privacy')
  return (
    <main class="privacy">
      <h1>Privacy</h1>
      <p>Pipe has no server of its own, no ads and no analytics.</p>

      <h2>What stays on this device</h2>
      <p>
        Your browser keeps the games you follow, hide, join and separate, how you look at your library, the stores you connected, and a copy
        of your library at each of them. Disconnecting a store removes its copy. Clearing this site's data removes all of this, and does not
        sign you out of a store: disconnect it first.
      </p>

      <h2>Your accounts</h2>
      <p>
        You sign in on the store's own page, and Pipe never sees your password. It reads your name there and the games you own. With FKN's
        extension Pipe uses the session your browser already has.
      </p>
      <p>
        Without the extension FKN keeps the cookies of your sign-in on this device. Disconnecting the store removes them, also those of a
        site that you sign in through. A window that the store itself opens for that, such as Google's at GOG, keeps its own until you press
        Reset site data in FKN's bar there. If you say yes to it, FKN also keeps the store's cookies encrypted in your FKN account. They stay
        there after you disconnect, until you remove the sign-in on FKN's Account page under Website sign-ins.
      </p>

      <h2>Who is asked</h2>
      <p>
        FKN asks the stores about the games you look at, search, own or follow, and for prices in the country of your time zone,
        as <Outward href="https://fkn.app/privacy">its privacy policy</Outward> says. FKN's servers see your IP address, and so does
        Cloudflare, which serves Pipe and FKN and keeps logs of its own. In FKN Desktop these questions can leave from your own connection.
      </p>
      <p>
        Your own browser asks these sites for lists, pictures, films, downloads and games that play here, and with FKN's extension also for
        searches, game pages and your library. They see your IP address:
      </p>
      <ul>
        {Object.entries(HOSTS).map(([owner, { own, inside = [] }]) => <li key={owner}><b>{owner}</b> <span>{[...own, ...inside].join(', ')}</span></li>)}
      </ul>
      <p>A game that plays here, and a file that its maker keeps elsewhere, can reach other sites of its maker's choice.</p>

      <h2>Questions</h2>
      <p>
        Ask at <Outward href="https://github.com/banou26/pipe/issues">github.com/banou26/pipe</Outward>. Pipe is independent of these stores.
        The names, pictures and texts of the games belong to their owners.
      </p>
      <p>Last updated January 1, 2027</p>
    </main>
  )
}
