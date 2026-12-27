/**
 * trip-pay.ts: the pay of the Long Night and the Front (sim/trip.ts) on its way home. Offline it is written onto the
 * soldier on this device the moment the result is in, once for each round; online the server does that and this only
 * keeps the number for the page and the line in Haven.
 */
import { readableSave } from '../sim/save';
import { NO_PAY, type TripPay } from '../sim/trip';
import { payTrip, type TripDeeds } from '../sim/trip-deeds';
import { hasProfile, readProfile, writeProfile } from './profile';
import { bringHome } from './travel';

/** Onto the soldier on this device, with what they did that the challenges, the season and the skins count. False, and nothing written, when there is one that the war could not read either. */
export function creditProfile(pay: TripPay, deeds?: TripDeeds): boolean {
  const raw = readProfile();
  if (raw === null ? hasProfile() : !readableSave(raw)) return false;
  writeProfile(payTrip(raw, pay, deeds, Date.now() / 1000));
  return true;
}

/** What a result says of you. */
export interface Verdict { won: boolean; pay: TripPay }

export class TripPurse {
  private open = true;
  private said: Verdict = { won: false, pay: NO_PAY };
  private total = NO_PAY;
  /** `credit` writes it down and says whether it could; `home` turns the trip's total into the line for Haven. */
  constructor(private readonly credit: (pay: TripPay) => boolean, private readonly home: (total: TripPay) => string) {}

  /** A round is going on: its result will pay. */
  playing(): void { this.open = true; }

  /** The result is up, asked every frame: pays the first time and answers the same from then on, also when you fall while it is up. */
  settle({ won, pay }: Verdict): Verdict {
    if (!this.open) return this.said;
    this.open = false;
    this.said = { won, pay: pay.scrap && this.credit(pay) ? pay : NO_PAY };
    if (this.said.pay.scrap) {
      this.total = { scrap: this.total.scrap + pay.scrap, xp: this.total.xp + pay.xp };
      bringHome([this.home(this.total)]);
    }
    return this.said;
  }
}
