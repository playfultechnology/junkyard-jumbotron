# Junkyard Jumbotron — browser edition

A clean, independent, experimental re-implementation of the MIT Media Lab Junkyard Jumbotron interaction: join a collection of heterogeneous browser displays, photograph the physical arrangement, and use the recovered geometry to show one image or moving video across them. Inspired also by the more recent jyjt.video workflow. This project does not incorporate original project source code.

## Mobile calibration update (0.1.1)

The camera capture now uses a smaller processing image, releases the live camera before detection, and runs the detector in a dedicated Web Worker with progress, cancellation and a 25-second deadline. Unnecessary video rendering pauses during calibration. OpenCV is optional and disabled by default. If a photo has small markers, move closer while keeping all displays visible, or use manual corners.

## GitHub Pages deployment

1. Copy the contents of this directory (including the empty `.nojekyll` file) into the root of your existing Git repository. Do not replace its `.git` directory. Keep `index.html` at the repository root. All application asset paths are relative and support GitHub Pages project URLs.
2. Commit and push the files to your existing publishing branch (typically `main`). No build step is required for deployment. For example, from your repository: `git add .`, `git commit -m "Add browser Jumbotron"`, then `git push`.
3. On GitHub, open the repository's **Settings → Pages**. Under **Build and deployment**, select **Deploy from a branch**, choose your publishing branch and **/(root)**, then **Save**.
4. After the deployment succeeds, use **Visit site** in the Pages settings. For a typical project repository, the URL is `https://USERNAME.github.io/REPOSITORY/`. Enable **Enforce HTTPS** if available. Open this same HTTPS address on the controller and displays.
5. Subsequent pushes to the selected branch automatically redeploy the site. The `.nojekyll` file tells Pages to publish the static files without Jekyll processing.

GitHub Pages serves the files only. Quick join uses external PeerJS signaling; OpenCV.js is loaded from a CDN when enabled. Manual pairing and the local detector avoid those two services. No custom server or GitHub Actions workflow is required. The Pages site is generally public; do not include private files in the publishing source.

## Quick start

**Deploy:** upload `index.html`, `style.css`, `app.js`, `geometry.js`, `detection-client.js`, `detector-worker.js` and `render.js` to any static HTTPS hosting provider. Alternatively upload the generated **`jumbotron.html`** alone (no build step or local package dependencies). GitHub Pages, Cloudflare Pages, Netlify, or an existing HTTPS site are suitable. Open the same URL on every device. The controller and all displays must stay open.

**Local development:** from this folder, run `python3 -m http.server 8000` (or `npm start`) and visit `http://localhost:8000` in a browser. This is only a static file server; none of the app logic executes on it. `http://192.168.x.x:8000` is generally not a secure context on other devices; deploy over HTTPS for camera and screen sharing. Opening the standalone file directly may work for some features, but browsers differ in file-origin permissions; HTTPS is recommended. No Node server, Python service, database, or install on display devices is required.

### 1. Connect

* Choose **Create a wall** on the controller. Quick join starts automatically using PeerJS Cloud. Once the controller says **Ready to join**, share the five-character code or copy the join link.
* On each display, open the link to connect automatically, or select **Join a wall** and enter the code. The host sends a canvas video stream and control messages using WebRTC. If signaling is unavailable, retry or use manual pairing.
* For zero signaling-service mode, choose **Manual pairing** on the controller. Copy the offer JSON to a display's **Manual pairing** panel, generate an answer, copy the answer back, and click **Connect display** on the host. Repeat for each screen. You can exchange the JSON by whatever trusted means you already have; this app does not send it to any broker. Manual mode defaults to no ICE servers, suitable for peers with reachable local network addresses. In **Advanced ICE configuration**, you can provide your own STUN/TURN servers if needed. Both ends must configure their own ICE servers before pairing.
* Once connected, select **Enter display / fullscreen** on each display. Check that each display has reported its dimensions on the controller before taking the photo. If the browser does not support fullscreen (including some mobile browsers), the display uses its actual visible viewport instead. Keep browser chrome and orientation stable.

### 2. Calibrate

1. Choose **Show markers**. Arrange the screens flat, preferably on a common plane. The marker appears centered on a white screen; each display has a unique ID and a rotation-sensitive 8×8 fiducial.
2. Photograph every screen at once, from a reasonably straight-on position. Use the controller's camera, or upload a picture taken on a separate camera. The controller performs all detection locally. The image is downscaled to a maximum edge of 1200 pixels for processing; make sure the markers are large enough in the photograph.
3. The default detector is the lightweight local JavaScript detector, running in a dedicated Web Worker. If markers are missed, optionally check **Try OpenCV.js if markers are missed (optional, internet)** and select Detect markers again. OpenCV.js 4.10.0 runs in the same isolated worker only if the local detector misses displays. The controller terminates a stuck worker after 25 seconds, retaining completed local results. Cancel detection or use manual corner selection at any time. Each marker is decoded with orientation bits and a 16-bit check value, then mapped to the reported normalized screen rectangle to infer the screen's four projected corners.
4. Review the green outlines. If necessary, select a display in **Manual correction** and click its four actual visible screen corners in the display's native orientation, starting at its top-left and continuing clockwise. The device ID is written at the bottom-left of its marker screen. For a rotated device, its native top-left may not be the photograph's top-left. The correction replaces the inferred outline for that display. The controller supports a subset of detected displays, but omitted screens remain uncalibrated.
5. Select **Apply calibration**, inspect the layout preview, then **Show content**. If any screen is moved or rotated, return to markers and recalibrate. Changes to viewport dimensions automatically invalidate that display's transform.

### 3. Show content

Choose the animated test pattern, a local image/video file, or screen sharing (where the browser supports `getDisplayMedia`). Contain/cover fits the source to the calibrated wall aspect. Pause/play controls the animation or local video. The canvas stream is 1280×720 at a requested 25 fps, silent, and shared as a WebRTC video track with each display; browsers may adapt frame rate and resolution. The controller's preview is always a 16:9 raster, so it can look stretched when the calibrated wall has another aspect. The visible wall uses the calibrated proportions instead. Stop screen sharing with the browser's share control or switch to the test pattern or another file.

## Architecture

```
   Controller browser
      camera / photo -> OpenCV.js or local detector
                     -> oriented marker corners
                     -> screen corner extrapolation
                     -> wall bounding rectangle / homographies
      file / screen / pattern -> 1280x720 canvas -> captureStream()
                 |                                      |
         WebRTC data channel                       WebRTC video
                 |                                      |
                 +--------------+-----------------------+
                                v
                     Each display browser
                 homography + received video texture
                       -> WebGL fragment shader
                       -> physical display viewport
```

The controller is the only producer. Each receiver maps local normalized pixel coordinates through a 3×3 projective transformation to shared texture UV coordinates. No crop frames are generated on a server. Physical gaps remain gaps; displays of different sizes and arbitrary in-plane orientations can be represented. This is viewpoint-based planar alignment, not full 3D pose estimation. The common surface is defined by the calibration photo's projected coordinates; strong perspective or lens distortion can make it visually skewed. Photograph straight-on for best results.

Quick join uses two PeerJS connections per display (reliable control and one-way media). Manual mode uses native `RTCPeerConnection` with one data channel and one video track per display. Both transport the same small control protocol:

| Message | Direction | Meaning |
| --- | --- | --- |
| `welcome` | host → display | assigned numeric ID and current mode |
| `geometry` | display → host | viewport size and marker bounds in normalized coordinates |
| `transform` | host → display | nine row-major homography coefficients, or null to invalidate |
| `mode` | host → display | markers or content |
| `removed` | host → display | host requests disconnect |
| `bye` | display → host | display closes |

### Files

| File | Purpose |
| --- | --- |
| `index.html`, `style.css` | Responsive controller and receiver interface |
| `app.js` | UI, session lifecycle, native and PeerJS connections, camera, source canvas |
| `geometry.js` | Fiducial encoding/decoding, homography solver and screen extrapolation |
| `detector.js` | Local-first detector and optional OpenCV.js contour detection |
| `render.js` | GPU texture sampling using projective transforms |
| `detection-client.js`, `worker-entry.js`, `detector-worker.js` | Cancellable worker client, entry point and generated classic worker |
| `build.mjs`, `jumbotron.html` | Dependency-free worker and standalone HTML build and generated output |
| `tests/` | Geometry, detector and optional real-browser smoke tests |

## Tests and known limitations

Run `npm run build` after editing sources, then `npm test` with Node 18+ (no npm install). The tests cover geometry, rotated markers, 1200px worker detection, preservation of local results if OpenCV fails, and worker cancellation/deadlines. A Playwright smoke test is provided (`python3 tests/browser_smoke.py` after starting a server on localhost:8765). Managed Chromium blocked navigation to localhost, so the browser smoke test could not execute. **Actual WebRTC playback, OpenCV.js runtime integration, camera capture, PeerJS Cloud connectivity and cross-device browser behavior are not verified here.** Test with two devices before using for an installation.

* No custom backend is required, but quick join uses third-party signaling and STUN, and optional OpenCV detection loads third-party code. For a fully offline session, use manual pairing, disable OpenCV.js, and serve the assets locally or make them available beforehand. Offline browser-to-browser network reachability still matters. On restrictive Wi-Fi or across NATs, TURN may be required; the app provides no managed TURN service.
* WebRTC delivers the same media source, but receiver jitter buffers, decoding and refresh timing differ. This prototype does not implement frame-locked playback, calibrated latency compensation, hardware genlock or audio distribution. Expect some visible temporal seams on fast motion.
* Host upstream and encoder load grow with the number of connected devices. No SFU, multicast or adaptive tile stream is included. Large walls have not been benchmarked.
* There is no account system, access approval, persistent session, or automatic reconnection for a failed media connection. Anyone who knows the room code can join. Use it only with trusted participants and avoid sharing sensitive screen content. PeerJS signaling/STUN may expose connection metadata; TURN relays traffic when configured. Media and control channels use WebRTC encryption. Local photo/file data is processed in the controller, not uploaded to an image-processing server. A selected local image/video is nevertheless intentionally streamed to connected displays. External CDN scripts execute in the page; for a controlled deployment, review and self-host the pinned dependencies or use offline mode.
* Background tabs, battery-saving modes and device sleep can suspend rendering. Keep the host and displays foregrounded and plugged in. Screen Wake Lock is requested on displays when supported. Old browsers without WebRTC, canvas capture or WebGL are not supported.
* Fallback detection is not as robust as OpenCV under glare, dark environments, occlusions or small fiducials. Manual calibration is available. Recalibrate after moving devices, zooming browsers, changing orientation or changing the visible viewport.

## References

- Original MIT Media Lab project: https://github.com/mitmedialab/Junkyard-Jumbotron
- Recent browser implementation: https://jyjt.video/
- PeerJS: https://peerjs.com/client/getting-started
- OpenCV.js: https://docs.opencv.org/4.10.0/d0/d84/tutorial_js_usage.html
- Canvas capture: https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/captureStream

This experimental implementation is not affiliated with MIT Media Lab or jyjt.video.
