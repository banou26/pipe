import { render } from 'preact'
import { Provider, useQuery } from 'urql'

import { createLiveClient } from '../fanout/page.ts'
import { gql } from './generated/index.ts'
import { handleRequest } from './worker.ts'

const ORIGINS = gql(`query Origins { origins { id name url } }`)

const Home = () => {
  const [{ data }] = useQuery({ query: ORIGINS })
  return <ul>{data?.origins.map(origin => <li key={origin.id}>{origin.name}</li>)}</ul>
}

render(<Provider value={createLiveClient(handleRequest)}><Home /></Provider>, document.getElementById('pipe')!)
