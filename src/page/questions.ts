import { gql } from '../generated/index.ts'

// What each page asks the worker. A card and a game's own page read the same game, so what one learned the other shows.

export const CARD = gql(`fragment Card on Game {
  uri title kind stage developers releaseDate systems isOwned isFollowed isHidden
  covers { url width height preview }
  listings { uri origin isOwned price { amount fullAmount currency saleEnds } webPlayer { url } }
}`)

export const PLACES = gql(`query Places { origins { id name url isStore providers providersUrl } genres { id name } }`)

export const GAME_PAGE = gql(`subscription GamePage($input: GamePageInput!) {
  gamePage(input: $input) { games { ...Card } hasMore sources { origin state } }
}`)

export const SHELVES = gql(`subscription Shelves($inputs: [GamePageInput!]!) { shelves(inputs: $inputs) { games { ...Card } sources { origin state } } }`)

export const LIBRARY = gql(`subscription Library { library { games { ...Card } sources { origin state } } }`)

export const GAME = gql(`subscription Game($uri: String!) {
  game(uri: $uri) {
    sources { origin state }
    game {
      ...Card
      publishers summary genres tags languages
      description { heading paragraph items image }
      screenshots { url width height preview }
      videos { embedUrl files { url type } thumbnail }
      requirements { system minimum recommended }
      links { name url }
      listings {
        url title version systems
        price { payUrl }
        rating { score count }
        webPlayer { url width height }
        launcher
        files { uri name kind systems language version size isFree parts { id size } }
      }
    }
  }
}`)

export const ACCOUNTS = gql(`subscription Accounts { accounts { origin state name isLinked } }`)
export const SIGN_IN = gql(`subscription SignIn($origin: String!, $provider: String!) { signIn(origin: $origin, provider: $provider) { url endUrl } }`)

export const FOLLOW = gql(`mutation Follow($uri: String!, $on: Boolean!) { follow(uri: $uri, on: $on) }`)
export const HIDE = gql(`mutation Hide($uri: String!, $on: Boolean!) { hide(uri: $uri, on: $on) }`)
export const JOIN = gql(`mutation Join($uris: [String!]!) { join(uris: $uris) }`)
export const SPLIT = gql(`mutation Split($uris: [String!]!) { split(uris: $uris) }`)
export const DOWNLOAD = gql(`mutation Download($file: String!, $part: String!) { download(file: $file, part: $part) { url isPage } }`)
export const CONNECT = gql(`mutation Connect($origin: String!) { connect(origin: $origin) { origin state name isLinked } }`)
export const DISCONNECT = gql(`mutation Disconnect($origin: String!) { disconnect(origin: $origin) }`)
