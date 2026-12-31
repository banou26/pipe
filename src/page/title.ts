import { useEffect } from 'preact/hooks'

const APP_NAME = document.title

export const useTitle = (name?: string) => {
  useEffect(() => { document.title = name ? `${name} - ${APP_NAME}` : APP_NAME }, [name])
}
