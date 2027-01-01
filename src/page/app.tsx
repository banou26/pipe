import type { IconName } from './parts/icon.tsx'
import type { PlacesQuery } from '../generated/graphql.ts'

import { Link, Route, Switch, useLocation } from 'wouter-preact'

import { Browse, Search } from './pages/browse.tsx'
import { Game } from './pages/game.tsx'
import { Home } from './pages/home.tsx'
import { Library } from './pages/library.tsx'
import { Privacy } from './pages/privacy.tsx'
import { Settings } from './pages/settings.tsx'
import { Icon } from './parts/icon.tsx'
import { SearchField } from './parts/search-field.tsx'
import { SignIns } from './parts/sign-in-dialog.tsx'
import { Toasts } from './parts/toast.tsx'
import { placesOf, PlacesContext } from './places.ts'
import { useScrollMemory } from './scroll.ts'

const Way = ({ href, icon, name, look }: { href: string, icon: IconName, name: string, look?: string }) => {
  const [path] = useLocation()
  return <Link class={look} href={href} aria-label={name} aria-current={path === href ? 'page' : undefined}><Icon name={icon} /><span>{name}</span></Link>
}

const Header = () => (
  <header class="top">
    <Link class="logo" href="/">pipe</Link>
    <nav>
      <Way href="/" icon="home" name="Home" />
      <Way href="/browse" icon="grid" name="Browse" />
      <Way href="/library" icon="library" name="Library" />
      <Way href="/search" icon="search" name="Search" look="on-phones" />
    </nav>
    <SearchField />
    <Way href="/settings" icon="settings" name="Settings" look="icon-only" />
  </header>
)

export const App = ({ known }: { known: PlacesQuery }) => {
  useScrollMemory()
  return (
    <PlacesContext.Provider value={placesOf(known)}>
      <Header />
      <Switch>
        <Route path="/"><Home /></Route>
        <Route path="/browse"><Browse /></Route>
        <Route path="/search"><Search /></Route>
        <Route path="/library"><Library /></Route>
        <Route path="/settings"><Settings /></Route>
        <Route path="/privacy"><Privacy /></Route>
        <Route path="/game/:uri">{({ uri }) => <Game key={uri} uri={uri} />}</Route>
        <Route><main><p class="none">Nothing here</p></main></Route>
      </Switch>
      <SignIns />
      <Toasts />
    </PlacesContext.Provider>
  )
}
