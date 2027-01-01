import type { AnyVariables, TypedDocumentNode } from '@urql/core'

import { createRequest } from '@urql/core'
import { useEffect, useReducer, useRef } from 'preact/hooks'

import { createLiveClient } from '../../fanout/page.ts'
import { handleRequest } from '../worker.ts'

const client = createLiveClient(handleRequest)

/** The last answer to each question of late, so that a page one comes back to is there at once, and stands where it was. */
const answers = new Map<number, unknown>()
const KEPT = 60
/** What draws each part of the page anew, and the question it asks, whose answer has to stay for the next part that asks it. */
const askers = new Map<() => void, number>()
const keep = (key: number, answer: unknown) => {
  answers.delete(key)
  answers.set(key, answer)
  const asked = new Set(askers.values())
  if (answers.size > KEPT) answers.delete([...answers.keys()].find(old => !asked.has(old))!)
}

/** Tells each answer to a live question as it comes, and keeps none. Gives back what ends it. */
export const listen = <Data, Variables extends AnyVariables>(
  query: TypedDocumentNode<Data, Variables>, variables: Variables, hear: (answer: { data?: Data | undefined, error?: Error | undefined }) => void,
) => {
  const subscription = client.subscription(query, variables).subscribe(hear)
  return () => subscription.unsubscribe()
}

let round = 0
/** Asks every question on the page anew, those that failed too. */
export const askAgain = () => {
  round++
  for (const ask of askers.keys()) ask()
}

/**
 * The newest answer to a live question. While a changed question has none yet, the answer to the one before stands, and
 * `isOld` says so.
 */
export const useLive = <Data, Variables extends AnyVariables>(query: TypedDocumentNode<Data, Variables>, variables: Variables, isAsked = true) => {
  const { key } = createRequest(query, variables)
  const [, redraw] = useReducer<number, void>(count => count + 1, 0)
  const last = useRef<Data>(undefined)
  useEffect(() => {
    askers.set(redraw, key)
    return () => { askers.delete(redraw) }
  }, [key])
  useEffect(() => {
    if (!isAsked) return
    return listen(query, variables, ({ data, error }) => {
      if (error) console.error(error)
      if (!data) return
      keep(key, data)
      redraw()
    })
  }, [key, round, isAsked])
  const answer = answers.get(key) as Data | undefined
  if (answer) last.current = answer
  return { data: answer ?? last.current, isOld: !answer }
}

/** Has the worker do something. Rejects with the refusal's name as its message, `SignedOut`, or with what went wrong. */
export const ask = async <Data, Variables extends AnyVariables>(mutation: TypedDocumentNode<Data, Variables>, variables: Variables) => {
  const { data, error } = await client.mutation(mutation, variables).toPromise()
  if (error || !data) throw Error(error?.graphQLErrors[0]?.message ?? error?.message ?? 'No answer')
  return data
}

/** A question whose answer never changes, such as the places Pipe reads. */
export const askOnce = async <Data, Variables extends AnyVariables>(query: TypedDocumentNode<Data, Variables>, variables: Variables) => {
  const { data, error } = await client.query(query, variables).toPromise()
  if (!data) throw error ?? Error('No answer')
  return data
}
