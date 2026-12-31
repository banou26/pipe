import { render } from 'preact'

import { App } from './page/app.tsx'
import { askOnce } from './page/live.ts'
import { PLACES } from './page/questions.ts'
import './page/fonts.css'
import './page/style.css'

render(<App known={await askOnce(PLACES, {})} />, document.getElementById('pipe')!)
