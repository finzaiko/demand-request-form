export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
export const badRequest = (m = "Invalid request") => new HttpError(400, m);
export const unauthorized = (m = "Please sign in first") => new HttpError(401, m);
export const forbidden = (m = "You do not have access") => new HttpError(403, m);
export const notFound = (m = "Data not found") => new HttpError(404, m);
export const conflict = (m = "The data has changed, please reload the page") => new HttpError(409, m);

/** Ubah error unique-violation Postgres menjadi 409 dengan pesan ramah. */
export const mapDuplicate = (message: string) => (e: any): never => {
  const text = `${e?.message ?? ""} ${e?.errno ?? ""} ${e?.code ?? ""}`;
  if (text.includes("duplicate key") || text.includes("23505")) throw new HttpError(409, message);
  throw e;
};
