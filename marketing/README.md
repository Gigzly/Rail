# Rail launch pack

| What | Where |
|---|---|
| Live waitlist page | https://rail-wardrobe.lovable.app/waitlist |
| Waitlist page source (TanStack route in the Lovable project) | `waitlist.tsx` |
| Waitlist email (subject, preview text, body) | `waitlist-email.md` |
| Launch video (46s, vertical 1080×1920, with sound effects) | `Rail_launch_v5.mp4` |
| Video source (HTML scenes, renderer, audio synth) | `video-src/` |

## Waitlist data
- Database: Supabase project `rail-hackathon` (ref `vjvacusyadeuctivcirn`). This is **not** Gigzly production.
- Table: `waitlist` (email, name, pain, code, referred_by, created_at). RLS is on and anon users can't read it.
- RPCs: `join_waitlist(p_email, p_name, p_pain, p_ref)` and `waitlist_count()`.
- Each referral moves the referrer up 5 places. Share links look like `/waitlist?ref=CODE`.
- To see sign-ups: `select * from waitlist order by created_at;`

## Re-rendering the video
Run from inside `video-src/`:
```
NODE_PATH=$(npm root -g) node render.js video video.mp4
NODE_PATH=$(npm root -g) node render.js sfx sfx.json
python3 audio.py
ffmpeg -i video.mp4 -i audio.wav -c:v copy -af loudnorm=I=-14:TP=-1 -c:a aac -b:a 192k -shortest out.mp4
```

No emails have been sent. The email is a draft only.
