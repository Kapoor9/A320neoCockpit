// Choosing the city's tiles is spread over a few pictures (photo.js). A round that has been started has to be finished: it
// first marks every tile as "not needed" and only at the end takes those off the screen. Dropped half way (it was, whenever the
// view jumped: replay, another camera, zooming), the big blurred tiles of before stayed on the screen for good, on top of
// the detailed ones, and kept their place in memory.
export const settle = (run) => { if (run) while (!run.next().done); };
