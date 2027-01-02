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
        Your browser keeps the games you follow, hide, join and separate, or once did, how you look at your library, the stores you
        connected or began to, a copy of your library at each of them, and the ID of your FKN account once one is connected. Disconnecting a
        store removes its copy. Your choices and that ID stay here when you disconnect your FKN account. Somebody else who then connects
        theirs in this browser does not see them.
      </p>
      <p>
        Clearing this site's data removes all of this. It does not sign you out of a store, and with an FKN account connected your choices
        come back, so disconnect your FKN account first, and then your stores.
      </p>

      <h2>Your accounts</h2>
      <p>
        You sign in on the store's own page, and Pipe never sees your password. It reads your name there and the games you own. With FKN's
        extension Pipe uses the session your browser already has.
      </p>
      <p>
        Without the extension FKN keeps the cookies of your sign-in on this device. Disconnecting the store removes its cookies and signs you
        out of the site that you signed in through, unless that is a store you connected too. Other sites that a sign-in page reaches can
        leave cookies of their own in FKN's storage, which stay. If you say yes to it, FKN also keeps the store's cookies encrypted in your
        FKN account. They stay there after you disconnect, until you remove the sign-in on FKN's Account page under Website sign-ins.
      </p>
      <p>
        If you are signed in to FKN, Pipe connects that account by itself, until you disconnect it. With an FKN account connected, your
        choices and the stores you connected are kept there too for your other devices, encrypted by your browser first. A store that you
        disconnect then is disconnected on all of them. The first account that is connected in a browser also gets what was chosen there
        before.
      </p>
      <p>
        All of it stays in the account after you disconnect it. To remove it, disconnect your FKN account in Pipe on each of your devices,
        then press Delete FKN data for Pipe on fkn.app. It stays in your Trash there for 30 days.
      </p>

      <h2>Who is asked</h2>
      <p>
        FKN asks GOG and Steam about the games you look at, search, own or follow, and for prices in the country of your time zone,
        as <Outward href="https://fkn.app/privacy">its privacy policy</Outward> says. Without its extension your sign-ins and your library
        go through FKN too. FKN's servers see your IP address, and so does Cloudflare, which serves Pipe and FKN and keeps logs of its own. In
        FKN Desktop these questions can leave from your own connection.
      </p>
      <p>
        Your own browser asks these sites for lists, pictures, films, downloads, games that play here, and the games of itch.io that you look
        at or follow. With FKN's extension it also asks them for searches, game pages, your library and the files you bought. They see your IP
        address:
      </p>
      <ul>
        {Object.entries(HOSTS).map(([owner, { own, inside = [] }]) => <li key={owner}><b>{owner}</b> <span>{[...own, ...inside].join(', ')}</span></li>)}
      </ul>
      <p>A store's sign-in page, a game that plays here and a file that its maker keeps elsewhere can reach other sites too.</p>

      <h2>Questions</h2>
      <p>
        Ask at <Outward href="https://github.com/banou26/pipe/issues">github.com/banou26/pipe</Outward>. Pipe is independent of these stores.
        The names, pictures and texts of the games belong to their owners.
      </p>
      <p>Last updated January 2, 2027</p>
    </main>
  )
}
