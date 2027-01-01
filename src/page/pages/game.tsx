import type { ComponentChildren, TargetedEvent } from 'preact'
import type { AnswerState } from '../../generated/graphql.ts'
import type { FullGame } from '../games.ts'

import { useState } from 'preact/hooks'
import { useLocation } from 'wouter-preact'

import { dayText, languageText, moneyText, saleText, sizeText, soonText, SYSTEM_NAMES, systemsText } from '../formats.ts'
import { beginning, fileFor, ownSystem, pathOf, whenOf, wideCover } from '../games.ts'
import { isNamed } from '../hosts.ts'
import { ask, useLive } from '../live.ts'
import { Remedy, StoreNotes } from '../parts/account.tsx'
import { Act, actionHere, Downloads } from '../parts/act.tsx'
import { Cover } from '../parts/cover.tsx'
import { Icon } from '../parts/icon.tsx'
import { JoinDialog } from '../parts/join-dialog.tsx'
import { Menu } from '../parts/menu.tsx'
import { Outward } from '../parts/outward.tsx'
import { Pictures } from '../parts/pictures.tsx'
import { StoreMark } from '../parts/store-mark.tsx'
import { say } from '../parts/toast.tsx'
import { usePlaces } from '../places.ts'
import { FOLLOW, GAME, HIDE, JOIN, SPLIT } from '../questions.ts'
import { useTitle } from '../title.ts'

type Listing = FullGame['listings'][number]
type ShowFile = Parameters<typeof Act>[0]['showFile']

const Price = ({ listing: { origin, price, isOwned } }: { listing: Pick<Listing, 'origin' | 'price' | 'isOwned'> }) => {
  const { nameOf } = usePlaces()
  if (isOwned) return <span class="price">Owned</span>
  if (!price) return null
  const { amount, fullAmount, currency, saleEnds, payUrl } = price
  return (
    <span class="price">
      <b>{payUrl ? <Outward href={payUrl}>Name your price<span class="unseen"> at {nameOf(origin)}</span></Outward> : moneyText(amount, currency)}</b>
      {amount < fullAmount && <> <s><span class="unseen">was </span>{moneyText(fullAmount, currency)}</s> <span class="dim">{saleText(price)}</span>{saleEnds && <> <span class="dim">until {soonText(saleEnds)}</span></>}</>}
    </span>
  )
}

const Lead = ({ game, showFile }: { game: FullGame, showFile: ShowFile }) => {
  const { nameOf } = usePlaces()
  const [isJoining, setJoining] = useState(false)
  const { uri, isFollowed, isHidden } = game
  const listing = actionHere(game)?.listing
  const hide = async (on: boolean) => {
    await ask(HIDE, { uri, on })
    if (on) say('Hidden', { label: 'Undo', run: () => void hide(false) })
  }
  return (
    <div class="lead">
      <Cover game={game} width={640} />
      <div>
        <h1>{game.title}</h1>
        <p class="dim">{[game.developers.slice(0, 2).join(', '), whenOf(game), ...game.genres.slice(0, 3)].filter(Boolean).join(' · ')}</p>
      </div>
      <div class="acts">
        <Act game={game} class="main big" showFile={showFile} />
        <button class="square big" aria-label="Follow" title="Follow" aria-pressed={isFollowed} onClick={() => void ask(FOLLOW, { uri, on: !isFollowed })}><Icon name="follow" /></button>
        <Menu label="More" isBig>
          <button onClick={() => void hide(!isHidden)}>{isHidden ? 'Show again' : 'Hide'}</button>
          <button onClick={() => setJoining(true)}>Join with</button>
        </Menu>
        {listing && (listing.price || listing.isOwned) && <span class="cost" title={nameOf(listing.origin)}><StoreMark origin={listing.origin} size={18} /><Price listing={listing} /></span>}
      </div>
      {game.summary && <p class="summary">{game.summary}</p>}
      {isJoining && <JoinDialog game={game} onClose={() => setJoining(false)} />}
    </div>
  )
}

const KINDS = [['GAME', undefined], ['PATCH', 'Patches'], ['LANGUAGE', 'Languages'], ['EXTRA', 'Extras']] as const

const Files = ({ listing: { origin, files, isOwned } }: { listing: Listing }) => (
  <div class="files">
    {KINDS.map(([kind, name]) => {
      const some = files.filter(file => file.kind === kind)
      if (!some.length) return null
      return (
        <section key={kind}>
          {name && <h3>{name}</h3>}
          {some.map(file => (
            <div class="file" key={file.uri} id={file.uri}>
              <span>{file.name}</span>
              <span class="facts dim">
                <span>{systemsText(file.systems)}</span>
                <span>{file.language && languageText(file.language)}</span>
                <span>{file.version}</span>
                <span>{file.size && sizeText(file.size)}</span>
              </span>
              {file.parts.length > 0 && (file.isFree || isOwned) ? <Downloads origin={origin} file={file} /> : <span />}
            </div>
          ))}
        </section>
      )
    })}
  </div>
)

const Store = ({ game, listing, state = 'ANSWERED', isOpen, setOpen, showFile }: {
  game: FullGame, listing: Listing, state?: AnswerState | undefined, isOpen: boolean, setOpen: (isOpen: boolean) => void, showFile: ShowFile
}) => {
  const { nameOf } = usePlaces()
  const { uri, origin, title, url, rating, systems, files } = listing
  const file = fileFor(listing, ownSystem()) ?? files.find(({ kind }) => kind === 'GAME')
  const [, navigate] = useLocation()
  const separate = async () => {
    await ask(SPLIT, { uris: [uri] })
    // The page may stand at the address of the store that goes.
    navigate(pathOf(game.listings.find(other => other.uri !== uri)!.uri), { replace: true })
    say('Separated', { label: 'Undo', run: () => void ask(JOIN, { uris: game.listings.map(({ uri }) => uri) }) })
  }
  return (
    <li>
      <div class="store">
        <span class="store-name"><StoreMark origin={origin} size={24} /><b>{nameOf(origin)}</b></span>
        <span class="store-title">{title !== game.title && <>{title}<br /></>}<span class="dim">{systemsText(systems)}</span><Remedy origin={origin} state={state} page={url} /></span>
        <span class="dim" title={rating?.count ? `${rating.count} ratings` : undefined}>{rating && <><span class="unseen">Rating </span>{Math.round(rating.score)}%</>}</span>
        <span class="dim">{file?.version ?? listing.version}</span>
        <span class="dim size">{file?.size && sizeText(file.size)}</span>
        <Price listing={listing} />
        <span class="buttons">
          <Act game={game} listings={[listing]} showFile={showFile} />
          {files.length > 0 && <button class="square" aria-label="Files" title="Files" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}><Icon name="down" /></button>}
          <Menu label={`More at ${nameOf(origin)}`}>
            <Outward href={url}>Open on {nameOf(origin)}</Outward>
            {game.listings.length > 1 && <button onClick={() => void separate()}>Separate</button>}
          </Menu>
        </span>
      </div>
      {isOpen && <Files listing={listing} />}
    </li>
  )
}

const Description = ({ description }: Pick<FullGame, 'description'>) => {
  const [isWhole, setWhole] = useState(false)
  const blocks = description.filter(({ image }) => !image || isNamed(image))
  if (!blocks.length) return null
  const shown = isWhole ? blocks : beginning(blocks)
  return (
    <section>
      <h2>About</h2>
      <div class="prose">
        {shown.map(({ heading, paragraph, items, image }, index) =>
          heading ? <h3 key={index}>{heading}</h3>
            : items ? <ul key={index}>{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
              : image ? <img key={index} src={image} alt="" loading="lazy" />
                : <p key={index}>{paragraph}</p>)}
      </div>
      {shown.length < blocks.length && <button onClick={() => setWhole(true)}>Show more</button>}
    </section>
  )
}

const Requirements = ({ requirements }: Pick<FullGame, 'requirements'>) => {
  const [chosen, choose] = useState(ownSystem())
  const shown = requirements.find(({ system }) => system === chosen) ?? requirements[0]
  if (!shown) return null
  const { minimum, recommended } = shown
  return (
    <section>
      <h2>Requirements</h2>
      {requirements.length > 1 && <p class="buttons">{requirements.map(({ system }) => <button key={system} aria-pressed={system === shown.system} onClick={() => choose(system)}>{SYSTEM_NAMES[system]}</button>)}</p>}
      <div class="needs">
        {([['Minimum', minimum], ['Recommended', recommended]] as const).map(([name, lines]) => lines.length > 0 && (
          <div key={name}><h3>{name}</h3><ul>{lines.map(line => <li key={line}>{line}</li>)}</ul></div>
        ))}
      </div>
    </section>
  )
}

const Details = ({ game }: { game: FullGame }) => {
  const rows: [name: string, value: ComponentChildren][] = [
    ['Developer', game.developers.join(', ')],
    ['Publisher', game.publishers.join(', ')],
    ['Released', game.stage !== 'UPCOMING' && game.releaseDate && dayText(game.releaseDate)],
    ['Systems', systemsText(game.systems)],
    ['Genres', game.genres.join(', ')],
    ['Tags', game.tags.join(', ')],
    ['Languages', game.languages.map(languageText).join(', ')],
    ['Links', game.links.length > 0 && <span class="links">{game.links.map(({ name, url }) => <Outward key={url} href={url}>{name}</Outward>)}</span>],
  ]
  return (
    <section>
      <h2>Details</h2>
      <dl>{rows.filter(([, value]) => value).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    </section>
  )
}

/** Over the whole width a small picture is a blur of squares, and the soft cover behind it looks better. */
const showLarge = ({ currentTarget: image }: TargetedEvent<HTMLImageElement>) => { image.style.visibility = image.naturalWidth < 800 ? 'hidden' : 'visible' }

export const Game = ({ uri }: { uri: string }) => {
  const { data } = useLive(GAME, { uri })
  const { game, sources } = data?.game ?? { game: null, sources: [] }
  useTitle(game?.title)
  /** The stores whose list of files is open. */
  const [open, setOpen] = useState<readonly string[]>([])
  const toggle = (uri: string, isOpen: boolean) => setOpen(open => isOpen ? [...open, uri] : open.filter(other => other !== uri))
  const showFile: ShowFile = ({ uri }, file) => {
    toggle(uri, true)
    // By the next frame the list is drawn.
    requestAnimationFrame(() => document.getElementById(file.uri)!.querySelector('button')!.focus())
  }
  const isPending = !data || sources.some(({ state }) => state === 'PENDING')
  const { origins } = usePlaces()
  const stores = sources.filter(({ origin }) => origins.find(({ id }) => id === origin)?.isStore)
  if (!game) {
    return (
      <main>
        {isPending ? <div class="busy" /> : !sources.some(({ state }) => state === 'FAILED') && <p class="none">No such game</p>}
        <StoreNotes sources={stores} />
      </main>
    )
  }
  const cover = wideCover(game.covers)
  const [picture] = game.screenshots
  return (
    <main class="game" aria-busy={isPending}>
      <div class="banner">
        {cover && <img class="banner-soft" src={cover.preview ?? cover.url} alt="" />}
        {picture && <img src={picture.url} alt="" onLoad={showLarge} />}
      </div>
      <Lead game={game} showFile={showFile} />
      {game.listings.length > 0 && (
        <section>
          <h2>Stores</h2>
          <ul class="store-rows">{game.listings.map(listing => <Store key={listing.uri} game={game} listing={listing} state={sources.find(({ origin }) => origin === listing.origin)?.state} isOpen={open.includes(listing.uri)} setOpen={isOpen => toggle(listing.uri, isOpen)} showFile={showFile} />)}</ul>
        </section>
      )}
      <StoreNotes sources={stores.filter(({ origin, state }) => ['FAILED', 'NEEDS_VISIT'].includes(state) && !game.listings.some(listing => listing.origin === origin))} />
      <Pictures {...game} />
      <Description description={game.description} />
      <Requirements requirements={game.requirements} />
      <Details game={game} />
      {isPending && <div class="busy" />}
    </main>
  )
}
