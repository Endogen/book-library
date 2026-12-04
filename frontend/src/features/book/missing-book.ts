import { isApiError } from "@/lib/api/errors"
import { booksApi } from "@/lib/api/resources"

/**
 * Does the backend say this book does not exist? Only a 404, or a 422 for an id that is not even a valid id (no such book can exist; the id is the request's only input), counts: an outage, a timeout or a bad answer is "don't know",
 * so a hiccup never turns real books into 404 pages. Asked without the owner's cookie, which is enough because the
 * backend redacts a visitor's view of a book but never hides it.
 */
export async function isMissingBook(id: string): Promise<boolean> {
  try {
    await booksApi.get(id)
    return false
  } catch (error) {
    return isApiError(error) && (error.status === 404 || error.status === 422)
  }
}
