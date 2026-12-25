# Plan: Trips: late notices by text message

<!-- plan
index: Trips: late notices by text message
status: Parked
next: Only if a season shows late notices being missed; then register a toll-free number and build as `feat/trip-texts` (migration)
mockups: no
build: later: Opus, high
gemini: later: Neon, extra
-->

Status: **Parked** (Dec 22, 2026). The owner: check-ins and late notices go out as notifications and messages, "with
email as a backup and potentially text messages as well in the future". It needs [stage
2](../history/2026-12-trips-2-check-ins.md), whose outbox already treats a channel as one word in a row.

## Why it could be worth it

- A text reaches a phone that has a signal but no data, and one that never allowed notifications.
- It stands out. An email about someone overdue can lie unread for hours.
- **It isn't needed to start.** Until then a late notice goes out as a notification and an email, and the followers'
  page tells families to agree on a time to call.

## What would be sent

- **Only two things:** "Sam is 3 hours overdue", and the all-clear. No check-ins and no messages, which keeps the cost
  near nothing and the texts rare enough to be read.
- To the people on the trip and the followers who gave a mobile number **and said yes themselves**. The person overdue
  gets the question by text too, if they gave theirs for that.
- No place in it: the name, how long overdue, and the link. Texts get forwarded and aren't private.

## Saying yes

The person who gets the texts has to ask for them. AWS says so: "[Never send messages to recipients who haven't
explicitly asked](https://docs.aws.amazon.com/sms-voice/latest/userguide/best-practices.html)". So nobody can type in
somebody else's number, and there is no text that asks for permission.

1. **On the trip:** a member turns it on for their own number on the account page.
2. **At home:** a follower turns it on for themselves, on the page their private link opens. When the user makes the
   link, the sheet suggests asking them to.
3. Both see an empty box to tick, what they will get and how rarely, and links to the terms and the privacy page. Then
   they type in the code that arrives, which proves the number is theirs.
4. **STOP and HELP** always work. The carriers and AWS answer them, and a STOP turns the number off here too. The user
   sees who gets texts and who said stop, never the number.

## What it takes

- **Sender:** AWS, where the site runs. A toll-free number at [$2 a
  month](https://aws.amazon.com/end-user-messaging/pricing), against a local number at $1 plus $4.50 once and $2 to $10
  a month to be registered with the carriers. Each text is charged as well; look up the US price when picking this up.
- **Registration comes first,** and nothing can be sent before it is approved. It [asks
  for](https://docs.aws.amazon.com/sms-voice/latest/userguide/registrations-tfn-register.html) the site's address, a
  sample text, a picture of where people say yes, and public privacy and terms pages. A person without a company can
  register, without a tax number.
- **Code:** a `Texter` port next to the mailer, a third word for the outbox's channel, `phone_numbers` (number, whose,
  when they said yes and where, when they stopped), and one route for replies from AWS, which checks their signature.
- **A daily limit** for the whole site, so that a mistake or an abuser can't run up a bill. The privacy page and the
  terms name AWS and the texts.

## Things to get right

1. A text that wasn't delivered isn't a notice. The other two ways still go out every time.
2. Changing phones: a number that hasn't been used for a year is asked again.
3. Someone's number is shown to nobody else, staff included.

## Done when

- A follower with a plain phone says yes once, and gets one text when the person is 3 hours overdue and one when they
  turn up.
- STOP ends it at once, and the user sees that it did.

## Notes from the Dec 23 review

- Given 1-bar rural Georgia cell reality (where SMS succeeds when HTTPS/WebPush fail and needs no iOS Home Screen
  install for family at home), consider pulling this plan right behind Stage 2 rather than leaving it parked.
- When unparked, build `feat/trip-texts` with `Opus, high` / `Neon, extra`.
