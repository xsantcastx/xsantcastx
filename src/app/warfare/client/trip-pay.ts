/**
 * trip-pay.ts: the pay of the Long Night and the Front (sim/trip.ts) on its way home. Offline it is written onto the
 * soldier on this device the moment the result is in, once for each round; online the server does that and this only
 * keeps the number for the page and the line in Haven.
 */
import { readableSave } from '../sim/save';
import { creditSave, NO_PAY, type TripPay } from '../sim/trip';
import { hasProfile, readProfile, writeProfile } from './profile';
import { bringHome } from './travel';

/** Onto the soldier on this device. False, and nothing written, when there is one that the war could not read either. */
export function creditProfile(pay: TripPay): boolean {
  const raw = readProfile();
  if (raw === null ? hasProfile() : !readableSave(raw)) return false;
  writeProfile(creditSave(raw, pay));
  return true;
}

export class TripPurse {
  private open = true;
  private pay = NO_PAY;
  private total = NO_PAY;
  /** `credit` writes it down and says whether it could; `home` turns the trip's total into the line for Haven. */
  constructor(private readonly credit: (pay: TripPay) => boolean, private readonly home: (total: TripPay) => string) {}

  /** A round is going on: its result will pay. */
  playing(): void { this.open = true; }

  /** The result is up, asked every frame: pays the first time, and says what this round paid. */
  settle(pay: TripPay): TripPay {
    if (!this.open) return this.pay;
    this.open = false;
    this.pay = pay.scrap && this.credit(pay) ? pay : NO_PAY;
    if (this.pay.scrap) {
      this.total = { scrap: this.total.scrap + pay.scrap, xp: this.total.xp + pay.xp };
      bringHome([this.home(this.total)]);
    }
    return this.pay;
  }
}
