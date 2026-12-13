# REFILL NEPAL 💧

## Run it on your computer
    pip install -r requirements.txt
    python app.py
Open http://localhost:5000

## Put it online (Render)
Netlify cannot run this app, because it needs a running Python server.

1. Create a GitHub repository. Upload everything inside this folder, so that
   `app.py` and `render.yaml` are at the top level of the repository.
2. On render.com choose **New > Blueprint**, connect the repository and apply.
3. Open the `https://….onrender.com` address once the deploy shows **Live**.

No environment variables are required. Optional:
- `GOOGLE_MAPS_API_KEY`: adds the Google satellite layer

On the free plan the site sleeps when idle (the next visit is slow).

Tip: if `data/osm_cache.json` exists after running locally, upload it too. It is
used whenever OpenStreetMap cannot be reached.

## Mark a source as checked (green / red / yellow)
Edit `data/verified_sources.json`. Only add what someone has really checked.
Format (replace every value):

    [
      {
        "id": "node/123456789",
        "name": "Name of the source",
        "lat": 27.0,
        "lng": 85.0,
        "status": "flowing",
        "safety": "safe",
        "safety_note": "Who tested it and how",
        "checked": "YYYY-MM-DD"
      }
    ]

- `status`: flowing, not_flowing, seasonal, unknown
- `safety`: safe, unsafe, unverified. Use `safe` only with a real water test.
- To replace an OpenStreetMap point use its id (node/…, way/…); for a new one
  use any unique id.
- Checks older than 90 days show as Unknown.

"Find Nearest Water Source" lists only `flowing` + `safe` entries. If there are
none, it says so and shows the nearest mapped points as unconfirmed.

## Credits
Map data © OpenStreetMap contributors (ODbL). Leaflet 1.9.4 (BSD-2).
Photo: Ama Dablam, via Wikimedia Commons (author and licence on the file page):
https://commons.wikimedia.org/wiki/File:Himalayas,_Ama_Dablam,_Nepal.jpg

## Map views
Satellite (Esri imagery) and Street map work without a key. Check Esri's terms before a public launch.

For Google satellite inside the page: create a Maps JavaScript API key in Google Cloud
(billing must be set up), restrict it to your website, save it in a file named
`google_key.txt` next to `app.py`, and restart.

## Example points
`data/example_sources.json` holds made-up demo points. Delete the file to remove them.
They are never offered by "Find Nearest Water Source".

## Open it on any device
In VS Code, with `python app.py` running: open the **Ports** tab, choose
**Forward a Port**, type 5000 and sign in with GitHub if asked. Right-click the port,
set **Port Visibility** to **Public**, then open the forwarded https address on any
device. It works only while your computer is on and the app is running.

## Photos
Photos are not uploaded to the server. The phone shares them straight to WhatsApp (needs https).

## Health records
In `data/verified_sources.json`, an entry can also have `"history": {"2025": 5.1, "2026": 4.6}` (litres per minute), `"ntu"` and `"households"`. Visitors can only view them.
