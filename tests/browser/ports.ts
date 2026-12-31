/** A second checkout on the same computer takes others: `PIPE_PORT=4641 npx playwright test`. */
const port = Number(process.env.PIPE_PORT ?? 4631)

/** The build with a stand-in for FKN, and the one with FKN itself. */
export const FAKE = `http://localhost:${port}`
export const REAL = `http://localhost:${port + 4}`
