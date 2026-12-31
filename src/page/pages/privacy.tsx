import { ASKED_BY_THE_BROWSER } from '../hosts.ts'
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
        the store's cookies on this device, and encrypted in your FKN account if you say yes to that. With FKN's extension Pipe uses the
        session your browser already has.
      </p>

      <h2>Who is asked</h2>
      <p>
        FKN asks the stores for what they show everybody, as <Outward href="https://fkn.app/privacy">its privacy policy</Outward> says. These sites are
        asked by your own browser, for pictures, films, downloads and games that play here, and see your IP address:
      </p>
      <ul>
        {Object.entries(ASKED_BY_THE_BROWSER).map(([owner, hosts]) => <li key={owner}><b>{owner}</b> <span>{hosts.join(', ')}</span></li>)}
      </ul>

      <p>Pipe is independent of these stores. The names, pictures and texts of the games belong to their owners.</p>
    </main>
  )
}
