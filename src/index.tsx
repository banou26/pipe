import type { PlacesQuery } from './generated/graphql.ts'

import { render } from 'preact'

import { App } from './page/app.tsx'
import { askOnce } from './page/live.ts'
import { PLACES } from './page/questions.ts'
import './page/fonts.css'
import './page/style.css'

const place = document.body.appendChild(document.createElement('div'))
const draw = (known: PlacesQuery) => render(<App known={known} />, place)
const drawFailure = () => render(<main><p class="note none">Pipe did not start <button onClick={() => location.reload()}>Reload</button></p></main>, place)

draw({ origins: [], genres: [] })
askOnce(PLACES, {}).then(draw, drawFailure)
