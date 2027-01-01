// What Pipe knows of FKN's extension without FKN.
import { refusal } from '../sources/types.ts'

/**
 * Whether this browser can add it: it is for Chromium and Firefox on a computer. An iPad that asks for the pages of a computer
 * says that it is a Mac, and has a touch screen as no Mac does.
 */
export const canAddExtension = ({ userAgent, maxTouchPoints }: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> = navigator) =>
  /Chrome\/|Firefox\//.test(userAgent) && !/Android|Mobile/.test(userAgent) && !(/Macintosh/.test(userAgent) && maxTouchPoints > 1)

/** Whether FKN Desktop is there for this computer. The same look as that of its own page. */
export const canGetDesktop = ({ userAgent }: Pick<Navigator, 'userAgent'> = navigator) => /Windows NT|Linux x86_64/.test(userAgent)

/** What a site answered the person's own browser, unless it wants to look at them first, which it does on a page of its own. */
export const letIn = (response: Response) => {
  if (response.headers.get('cf-mitigated') === 'challenge') throw refusal('NeedsVisit')
  return response
}
