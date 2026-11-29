// Works out the skull's dots (skull.js) off the main thread, so the opening never stalls for it.
import { skullPoints } from './skull.js';
onmessage = (e) => {
  const pts = skullPoints(e.data);
  postMessage({ pts, sockets: pts.sockets });
};
