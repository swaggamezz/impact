/** Fout met een tekst die we letterlijk aan de gebruiker tonen. */
export class DocumentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DocumentError'
  }
}
