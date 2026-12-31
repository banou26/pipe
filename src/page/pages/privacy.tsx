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
        Your browser keeps the games you follow, hide, join and separate, the stores you connected, and a copy of your library at each of
        them. Disconnecting a store removes its copy. Clearing this site's data removes everything.
      </p>

      <h2>Your accounts</h2>
      <p>
        You sign in on the store's own page, and Pipe never sees your password. It reads your name there and the games you own. FKN keeps
        the store's cookies on this device, and encrypted in your FKN account if you say yes to that. A sign-in kept there stays after you
        disconnect, until you remove it on FKN's Account page under Website sign-ins. With FKN's extension Pipe uses the session your
        browser already has.
      </p>

      <h2>Who is asked</h2>
      <p>
        FKN asks the stores about the games you look at, search, own or follow, and for prices in the country of your time zone,
        as <Outward href="https://fkn.app/privacy">its privacy policy</Outward> says. Your own browser asks these sites for lists,
        pictures, films, downloads and games that play here, and with FKN's extension also for searches, game pages and your library.
        They see your IP address:
      </p>
      <ul>
        {Object.entries(HOSTS).map(([owner, { own, inside = [] }]) => <li key={owner}><b>{owner}</b> <span>{[...own, ...inside].join(', ')}</span></li>)}
      </ul>

      <p>Pipe is independent of these stores. The names, pictures and texts of the games belong to their owners.</p>
    </main>
  )
}
