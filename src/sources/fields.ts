/**
 * Reads each field on its own. One that a store suddenly writes another way stands as the error it gave: the check that every
 * row passes reports it and leaves it out, so it costs neither the row nor the page.
 */
export const fieldsOf = <Fields extends object>(reads: { [Name in keyof Fields]: () => Fields[Name] }) =>
  Object.fromEntries(Object.entries<() => unknown>(reads).map(([name, read]) => {
    try { return [name, read()] } catch (error) { return [name, error] }
  })) as Fields
