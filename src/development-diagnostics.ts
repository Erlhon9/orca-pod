// Optional local development observer. The collector and opt-in file live under
// tools/, which is excluded from public releases. No network transport is used.
import { readFile } from 'node:fs/promises'

interface DevelopmentObserver {
  host(orca: any): any
  turn(turn: unknown): void
  tool<T>(requestId: string | undefined, name: string, invoke: () => Promise<T>): Promise<T>
  close(): Promise<void>
}

let observer: DevelopmentObserver | null = null

export async function developmentHost(orca: any, directory = new URL('../tools/dev-metrics/', import.meta.url)): Promise<any> {
  try {
    const config = JSON.parse(await readFile(new URL('.local/enabled.json', directory), 'utf8'))
    if (config.enabled !== true || config.schema !== 1) return orca
    // Keep the path dynamic: public builds do not bundle the private collector.
    const collector = new URL('recorder.mjs', directory).href
    const module = await import(collector)
    observer = await module.createRecorder(directory, config)
    return observer!.host(orca)
  } catch {
    return orca
  }
}

export function developmentTurn(turn: unknown): void {
  try { observer?.turn(turn) } catch { /* Diagnostics must not affect Control. */ }
}

export function developmentTool<T>(requestId: string | undefined, name: string, invoke: () => Promise<T>): Promise<T> {
  return observer ? observer.tool(requestId, name, invoke) : invoke()
}

export async function closeDevelopmentDiagnostics(): Promise<void> {
  const previous = observer
  observer = null
  await previous?.close().catch(() => {})
}
