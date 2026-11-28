Rail launch pack (from the TES Startup Weekend hackathon session). Please file it with Gigzly ops: the waitlist page, the email draft and the launch video.

Repo: GitHub Gigzly/Rail, branch `marketing/launch-pack`, folder `marketing/`
- README.md: index of everything below
- Rail_launch_v5.mp4: 46s vertical (1080×1920) launch video with sound effects. It covers onboarding, uploading the closet, finding unworn clothes, outfits, selling and friends' wardrobes, then ends with the waitlist call to action.
- waitlist-email.md: email draft (subject, preview text, body). It has NOT been sent. Don't send it without Conor's explicit OK.
- waitlist.tsx: source for the waitlist page.
- video-src/: HTML scenes, renderer and audio synth, for re-rendering.

Live waitlist: https://rail-wardrobe.lovable.app/waitlist
The waitlist data lives in Supabase project rail-hackathon (ref vjvacusyadeuctivcirn), NOT Gigzly production. Table `waitlist`, RPC `join_waitlist`. Each referral moves the referrer up 5 places.

Clone with: git clone -b marketing/launch-pack https://github.com/Gigzly/Rail
