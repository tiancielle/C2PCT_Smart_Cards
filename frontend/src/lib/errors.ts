/** Message of an unknown caught value, for `catch (err)` blocks. */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
