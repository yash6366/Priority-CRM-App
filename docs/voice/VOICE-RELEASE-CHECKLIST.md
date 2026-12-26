# AI Voice release checklist

## Release the code (no real calls)

- [ ] Changes reviewed and merged
- [ ] `npm run build` and `node --test tests/*.test.mjs` pass
- [ ] Voice engine tests pass
- [ ] Android tests pass and the release is signed
- [ ] Database backed up, and both migrations tried on a copy
- [ ] After the update: sign-in, leads, tasks and calls work; AI Voice is as it was
- [ ] Someone knows how to go back ([guide](./VOICE-DEPLOYMENT-GUIDE.md))

## Open the Playground to staff

- [ ] Voice engine runs on the private network and shows Ready
- [ ] A Kannada speaker has done [Kavya's first test](./VOICE-PLAYGROUND-GUIDE.md#kavyas-first-test) with a real microphone
- [ ] Your real services and prices are entered and checked
- [ ] Paid services, if any, are approved with limits by the owner

## First real call

- [ ] Everything above
- [ ] [Compliance checklist](./VOICE-COMPLIANCE-CHECKLIST.md) done
- [ ] Calling provider connected, approved, and its number authorised
- [ ] One call to a phone you own, with recorded consent and a small limit ([steps](./VOICE-TELEPHONY-GUIDE.md#steps-for-any-provider))
- [ ] The phone number and the owner's permission for this call written down
- [ ] Automatic calling still off
- [ ] Audio both ways, interruption, hang-up, final status, duration and cost checked

## First customers

- [ ] A small group who agreed, one call at a time, someone watching
- [ ] Every transcript read. Mishearings, wrong statements and missed opt-outs counted
- [ ] Automatic calling: one event, a small daily maximum, someone watching **Live Calls**
- [ ] The owner decides whether to continue
