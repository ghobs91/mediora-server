import { apiURL } from './api-url';

const PLACEHOLDER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';

// Library rows fall back to `posterPath: ""` when TMDB metadata could not be
// fetched, and callers still prefix the size segment. Anything that is not a
// real image path must not hit the proxy (it would 422 with no extension).
const IMAGE_PATH = /\.(jpg|jpeg|png|webp|svg|gif)$/i;

export function getImageURL(url: string | null) {
  return url && IMAGE_PATH.test(url) ? `${apiURL}/image-cache?i=${url}` : PLACEHOLDER;
}
