import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { createHash } from 'node:crypto';
import { Model, Types } from 'mongoose';
import {
  PaymentTransaction,
  PaymentTransactionDocument,
  PaymentStatus,
  PaymentMethod,
} from './schemas/payment-transaction.schema.js';
import { Counter, CounterDocument } from './schemas/counter.schema.js';
import {
  Itinerary,
  ItineraryDocument,
  ItineraryStatus,
} from '../itineraries/schemas/itinerary.schema.js';
import {
  SuggestedTrip,
  SuggestedTripDocument,
} from '../destinations/schemas/suggested-trip.schema.js';
import { DestinationsService } from '../destinations/destinations.service.js';
import type { CityExtras } from '../destinations/destination-city.types.js';
import { CreateQPayInvoiceDto } from './dto/create-qpay-invoice.dto.js';
import { ItineraryEmailService } from './itinerary-email.service.js';
import { PaymentSettingsService } from './payment-settings.service.js';
import { QPayClient, type QPayBankUrl } from './qpay/qpay.client.js';
import { PricingService, type PriceQuote } from '../pricing/pricing.service.js';
import { sanitizePlanSnapshot, tripFingerprint } from './plan-snapshot.js';
import {
  APPS_KEY_PREFIX,
  appsKey,
  appsTitle,
  isAppsOnlyPurchase,
  type AppCountry,
} from './apps-access.js';
import { allSectionKeys, sectionKeys } from './section-fingerprint.js';
import {
  MIN_PAID_CITIES,
  MULTI_CITY_KEY_PREFIX,
  distinctCities,
  multiCityKey,
  multiCityPrice,
  multiCityPrices,
  orderedCities,
} from './multi-city-access.js';
import {
  PAID_SECTIONS,
  SECTION_LABELS,
  normalizeSections,
  scaleToSections,
  sectionsPercent as sectionsShare,
  splitAmount,
  type PaidSection,
} from './section-pricing.js';
import { isDuplicateKeyError } from '../../common/utils/is-duplicate-key-error.js';
import { UserRole } from '../auth/schemas/user.schema.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';

/**
 * How long an unpaid invoice is offered to the payer, counted from its creation. A pending invoice older than this
 * is re-checked with QPay and then expired instead of being reused; the payer's dialog counts down to the same moment.
 */
const INVOICE_REUSE_WINDOW_MS = 15 * 60 * 1000;
/** Minimum gap between two QPay checks made because an invoice ran out of time. */
const EXPIRY_CHECK_SPACING_MS = 30 * 1000;
/** Reference numbers are numbered per calendar day in Ulaanbaatar time (UTC+8). */
const ULAANBAATAR_OFFSET_MS = 8 * 60 * 60 * 1000;
const DISPLAY_TIME_ZONE = 'Asia/Ulaanbaatar';
const HISTORY_LIMIT = 100;
/** QPay is an external call, so a bulk re-check runs a few at a time rather than all at once. */
const RECHECK_CONCURRENCY = 5;
const DEFAULT_TITLE = 'GoAylal аяллын бүрэн төлөвлөгөө';

export interface SectionQuoteResult {
  readonly currency: string;
  /** The price of each part on its own, before any discount (the discount is shown once, on the total). */
  readonly prices: Record<PaidSection, number>;
  readonly sections: readonly PaidSection[];
  /** The price of `sections` together (what the invoice would charge). */
  readonly total: number;
  /** `total` before the discount, and the discount itself (0 when none applies). */
  readonly baseTotal: number;
  readonly discountAmount: number;
  readonly discountName: string | null;
}

export interface QPayInvoiceResult {
  readonly transactionId: Types.ObjectId | string;
  readonly transactionNumber: string;
  readonly invoiceNumber: string;
  /** When the invoice stops being offered (ISO). The payer's countdown is derived from this, not from a client constant. */
  readonly expiresAt: string;
  /** What the payer is charged (after any discount). */
  readonly amount: number;
  /** The plan price before the discount; equal to `amount` when no discount applies. */
  readonly baseAmount: number;
  readonly discountAmount: number;
  readonly discountName: string | null;
  readonly currency: string;
  /** True for a free ready plan: it is already settled and unlocked, there is nothing to pay. */
  readonly free?: boolean;
  /** The parts of the plan this payment unlocks. */
  readonly sections?: readonly string[];
  readonly qpayInvoice: {
    readonly invoiceId: string;
    readonly qrText: string;
    readonly qrImage: string;
    readonly qPayShortUrl: string;
    readonly urls: readonly QPayBankUrl[];
  };
}

export interface PaymentHistoryItemDto {
  readonly id: string;
  readonly transactionNumber: string;
  readonly invoiceNumber: string;
  readonly title: string;
  readonly destinationName: string;
  readonly paymentMethod: string;
  readonly paymentMethodLabel: string;
  readonly bankName: string;
  readonly paidAt: string;
  readonly amount: number;
  readonly status: string;
  readonly statusLabel: string;
  readonly items: unknown[];
  readonly planSnapshot?: Record<string, unknown> | undefined;
}

export interface PaymentVerificationResult {
  readonly verified: boolean;
  readonly transactionNumber: string;
  readonly status: string;
  /** When the invoice stops being offered (ISO); informational once the payment is no longer pending. */
  readonly expiresAt: string;
  /** Set once the payment is completed (ISO). */
  readonly paidAt?: string | undefined;
}

export interface BulkTransactionsResult {
  readonly requested: number;
  readonly matched: number;
  /** Transactions whose status this action changed (settled / expired / refunded). */
  readonly modified: number;
  /** Transactions found to be paid at QPay and completed during this action. */
  readonly settled: number;
  /** Found but not eligible for the action (e.g. already completed), left untouched. */
  readonly skipped: number;
  readonly missingIds: readonly string[];
}

const STATUS_LABELS: Readonly<Record<PaymentStatus, string>> = {
  [PaymentStatus.PENDING]: 'Хүлээгдэж буй',
  [PaymentStatus.COMPLETED]: 'Амжилттай',
  [PaymentStatus.FAILED]: 'Амжилтгүй',
  [PaymentStatus.EXPIRED]: 'Хугацаа дууссан',
  [PaymentStatus.REFUNDED]: 'Буцаагдсан',
};

/** The moment an invoice stops being offered to the payer. */
function invoiceExpiresAt(transaction: { createdAt?: Date | undefined }): Date {
  return new Date(
    (transaction.createdAt?.getTime() ?? Date.now()) + INVOICE_REUSE_WINDOW_MS,
  );
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectModel(PaymentTransaction.name)
    private readonly paymentModel: Model<PaymentTransactionDocument>,
    @InjectModel(Itinerary.name)
    private readonly itineraryModel: Model<ItineraryDocument>,
    @InjectModel(Counter.name)
    private readonly counterModel: Model<CounterDocument>,
    @InjectModel(SuggestedTrip.name)
    private readonly tripModel: Model<SuggestedTripDocument>,
    private readonly qpay: QPayClient,
    private readonly emailService: ItineraryEmailService,
    private readonly pricing: PricingService,
    private readonly settings: PaymentSettingsService,
    private readonly configService: ConfigService,
    private readonly destinations: DestinationsService,
  ) {}

  /**
   * How long the status poll leaves QPay alone for one invoice, in ms. QPay forbids checking payments repeatedly:
   * `payment/check` is for after its callback. So by default (0) the poll never asks QPay and the payment is
   * settled by the callback (or by the payer pressing the check button). A positive value is an opt-in safety net
   * for a callback that never arrives.
   */
  private get statusCheckIntervalMs(): number {
    return (
      (this.configService.get<number>('qpay.statusCheckIntervalSeconds') ?? 0) *
      1000
    );
  }

  /** Atomic, instance-safe reference numbers: TRX-2026-1021-0001 / INV-2026-1021-0001. */
  private async nextReferences(): Promise<{
    transactionNumber: string;
    invoiceNumber: string;
  }> {
    const day = new Date(Date.now() + ULAANBAATAR_OFFSET_MS)
      .toISOString()
      .slice(0, 10);
    const counter = await this.counterModel
      .findOneAndUpdate(
        { _id: `payment-${day}` },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after' },
      )
      .lean()
      .exec();
    const suffix = `${day.slice(0, 4)}-${day.slice(5, 7)}${day.slice(8, 10)}-${String(counter?.seq ?? 1).padStart(4, '0')}`;
    return {
      transactionNumber: `TRX-${suffix}`,
      invoiceNumber: `INV-${suffix}`,
    };
  }

  /**
   * Creates the unlock-fee invoice. The amount is always the server-side price of the chosen (or default)
   * pricing plan after its best live discount. Authenticated payers are tied to their own itinerary;
   * guests are allowed only while guest checkout is enabled (dashboard setting, else GUEST_CHECKOUT_ENABLED).
   */
  async createQPayInvoice(
    dto: CreateQPayInvoiceDto,
    user?: AuthenticatedUser,
  ): Promise<QPayInvoiceResult> {
    if (!user && !(await this.settings.getEffective()).guestCheckoutEnabled) {
      throw new UnauthorizedException(
        'Төлбөр хийхийн тулд нэвтэрсэн байх шаардлагатай.',
      );
    }

    const email = (dto.email ?? user?.email)?.toLowerCase();
    if (!email) {
      throw new BadRequestException('Имэйл хаяг шаардлагатай.');
    }

    const itinerary = user
      ? await this.findPayableItinerary(dto.itineraryId, user)
      : null;
    const sections = normalizeSections(dto.sections);
    // Clubs and shops are sent only to the account that paid for them (see cityExtras), so a guest could never read them.
    if (
      !user &&
      sections.some((section) => section === 'clubs' || section === 'shopping')
    ) {
      throw new UnauthorizedException(
        'Club, shopping мэдээллийг авахын тулд нэвтэрсэн байх шаардлагатай.',
      );
    }
    if (!user && dto.appsCountry) {
      throw new UnauthorizedException(
        'Аяллын аппын заавар авахын тулд нэвтэрсэн байх шаардлагатай.',
      );
    }
    const cleanSnapshot = sanitizePlanSnapshot(dto.planSnapshot);
    // What each part is paid for is fixed by the choices made for it, taken from the plan before parts are stripped.
    const keys = sectionKeys(cleanSnapshot, sections);
    const planSnapshot = withPaidSections(cleanSnapshot, sections);
    const planHash = sha256(JSON.stringify(planSnapshot ?? {}));
    const dedupeKey = user
      ? `u:${user.sub}|${itinerary?._id.toString() ?? planHash}`
      : `g:${email}|${planHash}`;

    // A free ready plan is unlocked at once, without a QPay invoice. Only a signed-in payer can have one.
    if (user && dto.tripSlug && (await this.isFreeTrip(dto.tripSlug))) {
      return this.unlockFreeTrip({
        slug: dto.tripSlug,
        planHash,
        planSnapshot,
        itinerary,
        email,
        user,
        title: dto.title,
      });
    }

    const quote = scaleQuote(await this.pricing.quote(dto.planId), sections);
    // The country's app guides bought along with the plan: at their own price, and never a second time.
    const apps =
      user &&
      dto.appsCountry &&
      !(await this.appCountriesFor(user)).includes(dto.appsCountry)
        ? dto.appsCountry
        : null;
    const appsFee = apps ? (await this.appsPrice()).amount : 0;
    const appsKeys = apps ? [appsKey(apps)] : [];
    const amount = quote.finalPrice + appsFee;
    // An invoice is also stale once the plan or its price changed (the admin edited pricing since).
    const reusable = await this.reuseOrExpirePending(
      dedupeKey,
      (pending) =>
        pending.amount === amount &&
        (pending.sectionKeys ?? [])
          .filter((key) => key.startsWith(APPS_KEY_PREFIX))
          .join() === appsKeys.join() &&
        String(pending.planId ?? '') === quote.planId &&
        (pending.sections ?? []).join(',') === sections.join(','),
    );
    if (reusable) {
      return this.toInvoiceResult(reusable);
    }

    const title = dto.title?.trim() || DEFAULT_TITLE;
    const { transactionNumber, invoiceNumber } = await this.nextReferences();
    const invoice = await this.qpay.createInvoice({
      invoiceNumber,
      amount,
      description: `${title} (${amount.toLocaleString('en-US')}₮)`,
    });

    try {
      const transaction = await this.paymentModel.create({
        transactionNumber,
        invoiceNumber,
        itineraryId: itinerary?._id,
        userId: user ? new Types.ObjectId(user.sub) : undefined,
        amount,
        planId: new Types.ObjectId(quote.planId),
        planName: quote.planName,
        planDurationDays: quote.durationDays,
        sections,
        sectionKeys: [...keys, ...appsKeys],
        baseAmount: quote.basePrice + appsFee,
        discountAmount: quote.discountAmount,
        discountId: quote.discountId
          ? new Types.ObjectId(quote.discountId)
          : undefined,
        discountName: quote.discountName ?? undefined,
        currency: 'MNT',
        method: PaymentMethod.QPAY,
        status: PaymentStatus.PENDING,
        dedupeKey,
        qpayInvoiceId: invoice.invoiceId,
        qpayQrText: invoice.qrText,
        qpayQrImage: invoice.qrImage,
        qpayShortUrl: invoice.shortUrl,
        qpayUrls: [...invoice.urls],
        items: [
          ...splitAmount(quote.finalPrice, sections).map(
            ({ section, amount: part }) => ({
              name: `${title} — ${SECTION_LABELS[section]}`,
              quantity: 1,
              unitPrice: part,
              totalPrice: part,
            }),
          ),
          ...(apps
            ? [
                {
                  name: appsTitle(apps),
                  quantity: 1,
                  unitPrice: appsFee,
                  totalPrice: appsFee,
                },
              ]
            : []),
        ],
        customerEmail: email,
        planSnapshot: planSnapshot
          ? { ...planSnapshot, invoiceNumber, transactionNumber }
          : undefined,
      });
      return this.toInvoiceResult(transaction);
    } catch (err) {
      if (!isDuplicateKeyError(err)) {
        throw err;
      }
      // A concurrent request created the pending invoice for this payer and plan first.
      const winner = await this.paymentModel.findOne({
        dedupeKey,
        status: PaymentStatus.PENDING,
      });
      if (winner) {
        return this.toInvoiceResult(winner);
      }
      throw new ConflictException(
        'Нэхэмжлэх үүсгэх үед давхцал гарлаа. Дахин оролдоно уу.',
      );
    }
  }

  /** The countries whose travel-app guides this user has paid for. */
  async appCountriesFor(user: AuthenticatedUser): Promise<string[]> {
    const paid = await this.paymentModel
      .find({
        userId: new Types.ObjectId(user.sub),
        status: PaymentStatus.COMPLETED,
        sectionKeys: { $regex: `^${APPS_KEY_PREFIX}` },
      })
      .select('sectionKeys')
      .lean()
      .exec();
    const keys = paid
      .flatMap((doc) => doc.sectionKeys ?? [])
      .filter((key) => key.startsWith(APPS_KEY_PREFIX));
    return [...new Set(keys.map((key) => key.slice(APPS_KEY_PREFIX.length)))];
  }

  /** What one country's travel-app guides cost (the dashboard's value, else APPS_FEE_MNT): the site learns it here. */
  async appsPrice(): Promise<{ amount: number; currency: 'MNT' }> {
    return {
      amount: (await this.settings.getEffective()).appsFeeMnt,
      currency: 'MNT',
    };
  }

  /**
   * The invoice for one country's travel-app guides. Only a signed-in user can buy them, so that what was paid
   * for stays with the account. A country already paid for is not charged again.
   */
  async createAppsInvoice(
    country: AppCountry,
    user: AuthenticatedUser,
  ): Promise<QPayInvoiceResult> {
    if ((await this.appCountriesFor(user)).includes(country)) {
      throw new ConflictException(
        'Энэ улсын заавар аль хэдийн нээгдсэн байна.',
      );
    }
    const { amount } = await this.appsPrice();
    const dedupeKey = `u:${user.sub}|${appsKey(country)}`;
    const reusable = await this.reuseOrExpirePending(
      dedupeKey,
      (pending) => pending.amount === amount,
    );
    if (reusable) {
      return this.toInvoiceResult(reusable);
    }

    const title = appsTitle(country);
    const { transactionNumber, invoiceNumber } = await this.nextReferences();
    const invoice = await this.qpay.createInvoice({
      invoiceNumber,
      amount,
      description: `${title} (${amount.toLocaleString('en-US')}₮)`,
    });

    try {
      const transaction = await this.paymentModel.create({
        transactionNumber,
        invoiceNumber,
        userId: new Types.ObjectId(user.sub),
        amount,
        baseAmount: amount,
        discountAmount: 0,
        sectionKeys: [appsKey(country)],
        currency: 'MNT',
        method: PaymentMethod.QPAY,
        status: PaymentStatus.PENDING,
        dedupeKey,
        qpayInvoiceId: invoice.invoiceId,
        qpayQrText: invoice.qrText,
        qpayQrImage: invoice.qrImage,
        qpayShortUrl: invoice.shortUrl,
        qpayUrls: [...invoice.urls],
        items: [
          { name: title, quantity: 1, unitPrice: amount, totalPrice: amount },
        ],
        customerEmail: user.email.toLowerCase(),
      });
      return this.toInvoiceResult(transaction);
    } catch (err) {
      // A concurrent request created the pending invoice first.
      const winner = isDuplicateKeyError(err)
        ? await this.paymentModel.findOne({
            dedupeKey,
            status: PaymentStatus.PENDING,
          })
        : null;
      if (!winner) {
        throw err;
      }
      return this.toInvoiceResult(winner);
    }
  }

  /** What these cities' calculation costs. */
  multiCityAccess(
    cities: readonly string[],
    sights: readonly string[] = [],
  ): {
    amount: number;
    prices: number[];
    currency: 'MNT';
  } {
    const listed = orderedCities(cities);
    return {
      amount: multiCityPrice(listed, sights),
      prices: multiCityPrices(listed, sights),
      currency: 'MNT',
    };
  }

  /**
   * The payment by which this account already holds exactly this trip: the same cities, days, travellers, hotels,
   * tickets and attractions, at the same prices. Null once anything differs, which makes it a new calculation.
   */
  async paidMultiCityPlan(
    cities: readonly string[],
    user: AuthenticatedUser,
    sights: readonly string[] = [],
    plan?: unknown,
  ): Promise<string | null> {
    const wanted = tripFingerprint(sanitizePlanSnapshot(plan));
    if (!wanted) return null;
    const paid = await this.paymentModel
      .find({
        userId: new Types.ObjectId(user.sub),
        status: PaymentStatus.COMPLETED,
        sectionKeys: multiCityKey(distinctCities(cities), sights),
      })
      .select('planSnapshot')
      .sort({ createdAt: -1 })
      .lean()
      .exec();
    const same = paid.find(
      (doc) => tripFingerprint(doc.planSnapshot) === wanted,
    );
    return same ? String(same._id) : null;
  }

  /** The invoice for a several-city calculation. A trip already held at today's prices is not charged again. */
  async createMultiCityInvoice(
    cities: readonly string[],
    user: AuthenticatedUser,
    sights: readonly string[] = [],
    plan?: unknown,
  ): Promise<QPayInvoiceResult> {
    const wanted = distinctCities(cities);
    if (wanted.length < MIN_PAID_CITIES) {
      throw new BadRequestException(
        `Хамгийн багадаа ${MIN_PAID_CITIES} хот сонгоно уу.`,
      );
    }
    if (await this.paidMultiCityPlan(wanted, user, sights, plan)) {
      throw new ConflictException(
        'Энэ аяллын тооцоо аль хэдийн нээгдсэн байна.',
      );
    }
    const amount = multiCityPrice(wanted, sights);
    const key = multiCityKey(wanted, sights);
    const dedupeKey = `u:${user.sub}|${key}`;
    const reusable = await this.reuseOrExpirePending(
      dedupeKey,
      (pending) => pending.amount === amount,
    );
    if (reusable) {
      // The same cities can be asked for with other days or hotels: the profile keeps the trip as it is paid for.
      const snapshot = sanitizePlanSnapshot(plan);
      if (snapshot) {
        await this.paymentModel.updateOne(
          { _id: reusable._id, status: PaymentStatus.PENDING },
          { $set: { planSnapshot: snapshot } },
        );
      }
      return this.toInvoiceResult(reusable);
    }

    const title = `Олон хотын аяллын тооцоо (${wanted.length} хот)`;
    const { transactionNumber, invoiceNumber } = await this.nextReferences();
    const invoice = await this.qpay.createInvoice({
      invoiceNumber,
      amount,
      description: `${title} (${amount.toLocaleString('en-US')}₮)`,
    });

    try {
      const transaction = await this.paymentModel.create({
        transactionNumber,
        invoiceNumber,
        userId: new Types.ObjectId(user.sub),
        amount,
        baseAmount: amount,
        discountAmount: 0,
        sectionKeys: [key],
        planSnapshot: sanitizePlanSnapshot(plan),
        currency: 'MNT',
        method: PaymentMethod.QPAY,
        status: PaymentStatus.PENDING,
        dedupeKey,
        qpayInvoiceId: invoice.invoiceId,
        qpayQrText: invoice.qrText,
        qpayQrImage: invoice.qrImage,
        qpayShortUrl: invoice.shortUrl,
        qpayUrls: [...invoice.urls],
        items: [
          { name: title, quantity: 1, unitPrice: amount, totalPrice: amount },
        ],
        customerEmail: user.email.toLowerCase(),
      });
      return this.toInvoiceResult(transaction);
    } catch (err) {
      // A concurrent request created the pending invoice first.
      const winner = isDuplicateKeyError(err)
        ? await this.paymentModel.findOne({
            dedupeKey,
            status: PaymentStatus.PENDING,
          })
        : null;
      if (!winner) {
        throw err;
      }
      return this.toInvoiceResult(winner);
    }
  }

  /**
   * The earlier plan of this user that has exactly these choices (same city, days, travellers, hotel, route and
   * attractions), if any: which parts it covered and the payment to open it by. It is only shown to the user;
   * paying for the same plan again is allowed and is charged in full.
   */
  async previousPlanFor(
    rawSnapshot: unknown,
    user: AuthenticatedUser,
  ): Promise<{ sections: PaidSection[]; paymentId: string | null }> {
    const keys = allSectionKeys(sanitizePlanSnapshot(rawSnapshot));
    const paid = await this.paymentModel
      .find({
        userId: new Types.ObjectId(user.sub),
        status: PaymentStatus.COMPLETED,
        sectionKeys: { $in: Object.values(keys) },
      })
      .select('sectionKeys')
      .sort({ createdAt: -1 })
      .lean()
      .exec();
    const have = new Set(paid.flatMap((doc) => doc.sectionKeys ?? []));
    return {
      sections: PAID_SECTIONS.filter((section) => have.has(keys[section])),
      paymentId: paid[0] ? String(paid[0]._id) : null,
    };
  }

  /**
   * What each part of the plan costs right now (after the best live discount), and what the chosen parts cost
   * together: the same amounts an invoice would carry.
   */
  async quoteSections(
    sectionsInput: readonly string[] | undefined,
    planId?: string,
  ): Promise<SectionQuoteResult> {
    const quote = await this.pricing.quote(planId);
    const sections = normalizeSections(sectionsInput);
    const prices = Object.fromEntries(
      PAID_SECTIONS.map((section) => [
        section,
        scaleQuote(quote, [section]).basePrice,
      ]),
    ) as Record<PaidSection, number>;
    const scaled = scaleQuote(quote, sections);
    return {
      currency: 'MNT',
      prices,
      sections,
      total: scaled.finalPrice,
      baseTotal: scaled.basePrice,
      discountAmount: scaled.discountAmount,
      discountName: quote.discountName,
    };
  }

  /**
   * The club and shop information of a city that this caller may read: what they paid for in any plan for that city,
   * everything on a free ready plan of that city, and everything for an admin. Anyone else gets an empty object.
   */
  async cityExtras(
    cityKey: string,
    user: AuthenticatedUser | undefined,
    tripSlug?: string,
  ): Promise<CityExtras> {
    const { name, clubs, shops } = await this.destinations.findExtras(cityKey);
    const open =
      user?.role === UserRole.ADMIN ||
      (!!tripSlug && (await this.isFreeTripOfCity(tripSlug, cityKey, name)));
    const paid =
      open || !user
        ? new Set<string>()
        : await this.paidExtrasFor(cityKey, user);
    return {
      ...(clubs && (open || paid.has('clubs')) ? { clubs } : {}),
      ...(shops && (open || paid.has('shopping')) ? { shops } : {}),
    };
  }

  private async paidExtrasFor(
    cityKey: string,
    user: AuthenticatedUser,
  ): Promise<Set<string>> {
    await this.claimGuestPayments(user);
    // A free plan's snapshot names whatever city the client sent, so it proves nothing here (see isFreeTripOfCity).
    const payments = await this.paymentModel
      .find({
        userId: new Types.ObjectId(user.sub),
        status: PaymentStatus.COMPLETED,
        method: { $ne: PaymentMethod.FREE },
        'planSnapshot.destinationKey': cityKey,
        sections: { $in: ['clubs', 'shopping'] },
      })
      .select('sections')
      .lean()
      .exec();
    return new Set(payments.flatMap((doc) => doc.sections ?? []));
  }

  /** A free ready plan opens its own city only: its slug is `trip-<key>`, or its destination names the city. */
  private async isFreeTripOfCity(
    slug: string,
    cityKey: string,
    cityName: string,
  ): Promise<boolean> {
    const trip = await this.tripModel
      .findOne({ slug: slug.trim(), isActive: true, isFree: true })
      .select('slug destination')
      .lean()
      .exec();
    if (!trip) return false;
    return (
      trip.slug === `trip-${cityKey}` ||
      trip.destination.toLowerCase().includes(cityName.toLowerCase())
    );
  }

  private async isFreeTrip(slug: string): Promise<boolean> {
    return (
      (await this.tripModel.exists({
        slug: slug.trim(),
        isActive: true,
        isFree: true,
      })) !== null
    );
  }

  /**
   * Settles a free ready plan on the spot: a completed transaction of 0 ₮ (so the profile, receipt and unlock
   * work as for any paid plan) and the itinerary unlocked. Repeating the call for the same plan returns the
   * same transaction instead of creating another.
   */
  private async unlockFreeTrip(input: {
    slug: string;
    planHash: string;
    planSnapshot: Record<string, unknown> | undefined;
    itinerary: ItineraryDocument | null;
    email: string;
    user: AuthenticatedUser;
    title: string | undefined;
  }): Promise<QPayInvoiceResult> {
    const { slug, planHash, planSnapshot, itinerary, email, user } = input;
    const userId = new Types.ObjectId(user.sub);

    const freeKey = `${user.sub}|${slug}|${planHash}`;
    const findExisting = () =>
      this.paymentModel
        .findOne({ freeKey, status: PaymentStatus.COMPLETED })
        .select('+freeKey');
    const existing = await findExisting();
    if (existing) {
      await this.unlockItinerary(existing);
      return this.toInvoiceResult(existing);
    }

    const title = input.title?.trim() || DEFAULT_TITLE;
    const { transactionNumber, invoiceNumber } = await this.nextReferences();
    let transaction: PaymentTransactionDocument;
    try {
      transaction = await this.paymentModel.create({
        transactionNumber,
        invoiceNumber,
        freeKey,
        itineraryId: itinerary?._id,
        userId,
        amount: 0,
        baseAmount: 0,
        discountAmount: 0,
        currency: 'MNT',
        method: PaymentMethod.FREE,
        status: PaymentStatus.COMPLETED,
        paidAt: new Date(),
        items: [{ name: title, quantity: 1, unitPrice: 0, totalPrice: 0 }],
        customerEmail: email,
        planSnapshot: {
          ...planSnapshot,
          invoiceNumber,
          transactionNumber,
          freeTripSlug: slug,
          planHash,
        },
      });
    } catch (err) {
      // A concurrent request (a double submit) unlocked the same plan first: hand back that one.
      const winner = isDuplicateKeyError(err) ? await findExisting() : null;
      if (!winner) {
        throw err;
      }
      await this.unlockItinerary(winner);
      return this.toInvoiceResult(winner);
    }
    this.logger.log(
      `Free plan ${slug} unlocked as ${transaction.transactionNumber}`,
    );
    await this.afterSettlement(transaction);
    return this.toInvoiceResult(transaction);
  }

  /**
   * Verifies (and if paid, settles) a payment. Settlement only ever follows QPay's own confirmation;
   * `simulate` is honoured solely in QPAY_MOCK mode, which is impossible in production.
   */
  async verifyPayment(
    identifier: string,
    options: { simulate?: boolean } = {},
  ): Promise<PaymentVerificationResult> {
    const transaction = await this.findTransaction(identifier);
    if (!transaction) {
      throw new NotFoundException('Гүйлгээ олдсонгүй.');
    }
    return this.verifyTransaction(transaction, options.simulate === true);
  }

  /**
   * Public form of `verifyPayment`: only the transaction's own id is accepted. Transaction and invoice numbers are
   * sequential and guessable, so they must not let anyone read or trigger another payer's payment.
   */
  async verifyPaymentById(
    transactionId: string,
    options: { simulate?: boolean } = {},
  ): Promise<PaymentVerificationResult> {
    const transaction = await this.findByTransactionId(transactionId);
    return this.verifyTransaction(transaction, options.simulate === true);
  }

  /** QPay webhook: the body is never trusted, the payment is re-checked with QPay. */
  async handleCallback(paymentId: string | undefined): Promise<{
    received: boolean;
    verified: boolean;
    transactionNumber: string;
  }> {
    const transaction = paymentId
      ? await this.findTransaction(paymentId)
      : null;
    if (!transaction) {
      throw new NotFoundException('Харгалзах гүйлгээ олдсонгүй.');
    }
    const result = await this.verifyTransaction(transaction, false);
    return {
      received: true,
      verified: result.verified,
      transactionNumber: result.transactionNumber,
    };
  }

  /**
   * QPay webhook for one invoice. The invoice number is in the URL we gave QPay, so the transaction is found
   * without reading QPay's payload; the payment is then re-checked with QPay before anything is settled.
   */
  async handleInvoiceCallback(invoiceNumber: string): Promise<{
    received: boolean;
    verified: boolean;
    transactionNumber: string;
  }> {
    const transaction = await this.paymentModel.findOne({ invoiceNumber });
    if (!transaction) {
      throw new NotFoundException('Харгалзах гүйлгээ олдсонгүй.');
    }
    const result = await this.verifyTransaction(transaction, false);
    return {
      received: true,
      verified: result.verified,
      transactionNumber: result.transactionNumber,
    };
  }

  /**
   * Status for the payment dialog's poll. It reads our own record; QPay is not asked while an invoice is within
   * its time. Once it has run out of time it is re-checked with QPay exactly once and, if still unpaid, expired
   * (and cancelled at QPay), so the dialog and the database agree. Before that, QPay is asked only when
   * QPAY_STATUS_CHECK_INTERVAL_S is set, at most once per interval (a safety net for a callback that never arrived).
   */
  async getPaymentStatus(
    transactionId: string,
  ): Promise<PaymentVerificationResult> {
    const transaction = await this.findByTransactionId(transactionId);
    if (transaction.status === PaymentStatus.COMPLETED) {
      await this.unlockItinerary(transaction);
      return this.toVerification(transaction);
    }
    if (transaction.status !== PaymentStatus.PENDING) {
      return this.toVerification(transaction);
    }
    if (Date.now() >= invoiceExpiresAt(transaction).getTime()) {
      return this.expireIfUnpaid(transaction);
    }
    const interval = this.statusCheckIntervalMs;
    // The callback normally settles the payment within seconds, so QPay is not asked until the invoice has
    // been waiting a full interval, and then at most once per interval.
    const waitedLongEnough =
      Date.now() - (transaction.createdAt?.getTime() ?? 0) >= interval;
    if (
      interval > 0 &&
      waitedLongEnough &&
      (await this.claimQpayCheck(transaction._id as Types.ObjectId, interval))
    ) {
      return this.verifyTransaction(transaction, false);
    }
    return this.toVerification(transaction);
  }

  /**
   * An invoice that ran out of time: ask QPay once (a payment made at the last moment is settled, not lost), and
   * expire it only if it is still unpaid. A payment that arrives after this still settles (expired -> completed).
   */
  private async expireIfUnpaid(
    transaction: PaymentTransactionDocument,
  ): Promise<PaymentVerificationResult> {
    const id = transaction._id as Types.ObjectId;
    if (!(await this.claimQpayCheck(id, EXPIRY_CHECK_SPACING_MS))) {
      // Another request is already checking it; the next poll sees the outcome.
      return this.toVerification(
        (await this.paymentModel.findById(id)) ?? transaction,
      );
    }
    const result = await this.verifyTransaction(transaction, false);
    if (result.verified) {
      return result;
    }
    const expired = await this.paymentModel.findOneAndUpdate(
      { _id: id, status: PaymentStatus.PENDING },
      { $set: { status: PaymentStatus.EXPIRED } },
      { returnDocument: 'after' },
    );
    if (expired) {
      this.logger.log(`Payment ${expired.transactionNumber} expired`);
      await this.cancelAtQpay([expired]);
    }
    return this.toVerification(
      expired ?? (await this.paymentModel.findById(id)) ?? transaction,
    );
  }

  /** Atomically reserves the right to ask QPay about this invoice now; false when it was asked recently. */
  private async claimQpayCheck(
    transactionId: Types.ObjectId,
    intervalMs: number,
  ): Promise<boolean> {
    const claimed = await this.paymentModel.findOneAndUpdate(
      {
        _id: transactionId,
        status: PaymentStatus.PENDING,
        $or: [
          { lastQpayCheckAt: { $exists: false } },
          { lastQpayCheckAt: { $lte: new Date(Date.now() - intervalMs) } },
        ],
      },
      { $set: { lastQpayCheckAt: new Date() } },
    );
    return claimed !== null;
  }

  /** Closes invoices we gave up on at QPay too, so they cannot be paid later. Best effort, a few at a time. */
  private async cancelAtQpay(
    transactions: readonly PaymentTransactionDocument[],
  ): Promise<void> {
    const invoiceIds = transactions
      .map((t) => t.qpayInvoiceId)
      .filter((id): id is string => !!id);
    for (
      let start = 0;
      start < invoiceIds.length;
      start += RECHECK_CONCURRENCY
    ) {
      await Promise.all(
        invoiceIds
          .slice(start, start + RECHECK_CONCURRENCY)
          .map((id) => this.qpay.cancelInvoice(id)),
      );
    }
  }

  /** Re-checks every selected pending payment with QPay (a few at a time) and settles the paid ones. */
  async recheckMany(ids: readonly string[]): Promise<BulkTransactionsResult> {
    const { transactions, missingIds } = await this.loadByIds(ids);
    const pending = transactions.filter(
      (t) => t.status === PaymentStatus.PENDING,
    );
    const settled = (await this.verifyInChunks(pending)).filter(
      (r) => r.verified,
    ).length;
    return {
      requested: ids.length,
      matched: transactions.length,
      modified: settled,
      settled,
      skipped: transactions.length - pending.length,
      missingIds,
    };
  }

  /**
   * Closes stale pending invoices. Each is re-checked with QPay first, so a payment made after the modal
   * closed is settled instead of expired; only the still-unpaid ones become `expired`, in one write.
   */
  async expirePendingMany(
    ids: readonly string[],
  ): Promise<BulkTransactionsResult> {
    const { transactions, missingIds } = await this.loadByIds(ids);
    const pending = transactions.filter(
      (t) => t.status === PaymentStatus.PENDING,
    );
    const results = await this.verifyInChunks(pending);
    const settled = results.filter((r) => r.verified).length;
    const unpaidDocs = pending.filter(
      (_, index) => results[index]?.verified !== true,
    );
    const unpaid = unpaidDocs.map((t) => t._id as Types.ObjectId);

    const res =
      unpaid.length > 0
        ? await this.paymentModel
            .updateMany(
              { _id: { $in: unpaid }, status: PaymentStatus.PENDING },
              { $set: { status: PaymentStatus.EXPIRED } },
            )
            .exec()
        : null;
    await this.cancelAtQpay(unpaidDocs);
    const modified = res?.modifiedCount ?? 0;
    return {
      requested: ids.length,
      matched: transactions.length,
      modified,
      settled,
      skipped: transactions.length - settled - modified,
      missingIds,
    };
  }

  /** Records a manual refund. It only marks the payment: money is returned through QPay/the bank by support. */
  async markRefundedMany(
    ids: readonly string[],
  ): Promise<BulkTransactionsResult> {
    const { transactions, missingIds } = await this.loadByIds(ids);
    const res = await this.paymentModel
      .updateMany(
        {
          _id: { $in: transactions.map((t) => t._id) },
          status: PaymentStatus.COMPLETED,
        },
        { $set: { status: PaymentStatus.REFUNDED } },
      )
      .exec();
    return {
      requested: ids.length,
      matched: transactions.length,
      modified: res.modifiedCount,
      settled: 0,
      skipped: transactions.length - res.modifiedCount,
      missingIds,
    };
  }

  private async loadByIds(ids: readonly string[]): Promise<{
    transactions: PaymentTransactionDocument[];
    missingIds: string[];
  }> {
    const transactions = await this.paymentModel
      .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } })
      .exec();
    const present = new Set(transactions.map((t) => String(t._id)));
    return { transactions, missingIds: ids.filter((id) => !present.has(id)) };
  }

  /** Verifies in the order given, `RECHECK_CONCURRENCY` at a time. */
  private async verifyInChunks(
    transactions: readonly PaymentTransactionDocument[],
  ): Promise<PaymentVerificationResult[]> {
    const results: PaymentVerificationResult[] = [];
    for (
      let start = 0;
      start < transactions.length;
      start += RECHECK_CONCURRENCY
    ) {
      const chunk = transactions.slice(start, start + RECHECK_CONCURRENCY);
      results.push(
        ...(await Promise.all(
          chunk.map((t) => this.verifyTransaction(t, false)),
        )),
      );
    }
    return results;
  }

  async findUserPayments(
    user: AuthenticatedUser,
  ): Promise<PaymentHistoryItemDto[]> {
    await this.claimGuestPayments(user);
    // The history lists payments that happened. Invoices that were opened but never paid (pending, or expired
    // after the payer moved on) are not history, and the profile shows every entry here as paid.
    const docs = await this.paymentModel
      .find({
        userId: new Types.ObjectId(user.sub),
        status: PaymentStatus.COMPLETED,
        // Guides bought on their own are not a plan; bought with one, the payment is that plan's.
        $nor: [
          {
            sectionKeys: { $regex: `^${APPS_KEY_PREFIX}` },
            'sections.0': { $exists: false },
          },
        ],
      })
      .sort({ createdAt: -1 })
      .limit(HISTORY_LIMIT)
      .lean()
      .exec();

    return docs.map((doc) => ({
      id: doc._id.toString(),
      transactionNumber: doc.transactionNumber,
      invoiceNumber: doc.invoiceNumber,
      title: doc.items?.[0]?.name ?? 'GoAylal аяллын захиалга',
      destinationName:
        (doc.planSnapshot?.destinationName as string | undefined) ??
        'GoAylal аялал',
      paymentMethod: doc.method,
      paymentMethodLabel: 'QPay (QR код)',
      bankName: 'Хаан Банк / QPay',
      // Payers are in Mongolia; without a time zone a server running on UTC would show the time 8 hours early.
      paidAt: new Date(
        doc.paidAt ?? doc.createdAt ?? Date.now(),
      ).toLocaleString('mn-MN', { timeZone: DISPLAY_TIME_ZONE }),
      amount: doc.amount,
      status: doc.status,
      statusLabel: STATUS_LABELS[doc.status],
      items: doc.items ?? [],
      planSnapshot: doc.planSnapshot,
    }));
  }

  /** Receipt for the payer (or an admin). Anyone else gets 404 so existence is not disclosed. */
  async getReceipt(
    identifier: string,
    user: AuthenticatedUser,
  ): Promise<PaymentTransaction & { _id: Types.ObjectId }> {
    await this.claimGuestPayments(user);
    const transaction = await this.findTransaction(identifier, true);
    const isOwner = transaction?.userId?.toString() === user.sub;
    if (!transaction || (!isOwner && user.role !== UserRole.ADMIN)) {
      throw new NotFoundException('Төлбөрийн баримт олдсонгүй.');
    }
    return transaction as PaymentTransaction & { _id: Types.ObjectId };
  }

  /**
   * A guest payment is linked to an account only when the account's verified Google email matches
   * the payment email, and only for completed payments. The update is idempotent.
   */
  private async claimGuestPayments(user: AuthenticatedUser): Promise<void> {
    await this.paymentModel.updateMany(
      {
        userId: { $exists: false },
        customerEmail: user.email.toLowerCase(),
        status: PaymentStatus.COMPLETED,
      },
      { $set: { userId: new Types.ObjectId(user.sub) } },
    );
  }

  private async findPayableItinerary(
    itineraryId: string | undefined,
    user: AuthenticatedUser,
  ): Promise<ItineraryDocument | null> {
    // Placeholder ids such as "itn-temp" from an unsaved plan are simply "no itinerary".
    if (!itineraryId || !Types.ObjectId.isValid(itineraryId)) {
      return null;
    }
    const itinerary = await this.itineraryModel.findById(itineraryId);
    if (!itinerary || itinerary.userId?.toString() !== user.sub) {
      throw new NotFoundException('Аяллын хөтөлбөр олдсонгүй.');
    }
    if (itinerary.status === ItineraryStatus.UNLOCKED) {
      throw new ConflictException('Энэ хөтөлбөр аль хэдийн нээгдсэн байна.');
    }
    return itinerary;
  }

  /** The payer-facing lookup: by the transaction's own ObjectId only, so another payment cannot be guessed. */
  private async findByTransactionId(
    transactionId: string,
  ): Promise<PaymentTransactionDocument> {
    const transaction = Types.ObjectId.isValid(transactionId)
      ? await this.paymentModel.findById(transactionId).exec()
      : null;
    if (!transaction) {
      throw new NotFoundException('Гүйлгээ олдсонгүй.');
    }
    return transaction;
  }

  private async findTransaction(
    identifier: string,
    lean = false,
  ): Promise<PaymentTransactionDocument | null> {
    const filter = Types.ObjectId.isValid(identifier)
      ? { _id: new Types.ObjectId(identifier) }
      : {
          $or: [
            { transactionNumber: identifier },
            { invoiceNumber: identifier },
            { qpayInvoiceId: identifier },
          ],
        };
    const query = this.paymentModel.findOne(filter);
    return lean
      ? ((await query.lean().exec()) as PaymentTransactionDocument | null)
      : query.exec();
  }

  private async verifyTransaction(
    transaction: PaymentTransactionDocument,
    simulate: boolean,
  ): Promise<PaymentVerificationResult> {
    // An invoice we expired can still turn out to be paid (paid before it was cancelled, or an older
    // invoice that was never cancelled at QPay): the money arrived, so it is settled rather than ignored.
    if (
      transaction.status === PaymentStatus.PENDING ||
      transaction.status === PaymentStatus.EXPIRED
    ) {
      const paid =
        (simulate && this.qpay.isMock) ||
        (!!transaction.qpayInvoiceId &&
          (await this.qpay.isInvoicePaid(
            transaction.qpayInvoiceId,
            transaction.amount,
          )));
      if (paid) {
        const settled = await this.settle(transaction._id as Types.ObjectId);
        const current =
          settled ?? (await this.paymentModel.findById(transaction._id));
        return this.toVerification(current ?? transaction);
      }
    } else if (transaction.status === PaymentStatus.COMPLETED) {
      await this.unlockItinerary(transaction);
    }
    return this.toVerification(transaction);
  }

  /**
   * The single place a payment becomes completed. The conditional update makes it atomic and
   * one-way: concurrent verify/callback/recheck calls produce exactly one transition and one set
   * of side effects. Returns null when another caller already settled (or the state is terminal).
   */
  private async settle(
    transactionId: Types.ObjectId,
  ): Promise<PaymentTransactionDocument | null> {
    const settled = await this.paymentModel.findOneAndUpdate(
      {
        _id: transactionId,
        status: { $in: [PaymentStatus.PENDING, PaymentStatus.EXPIRED] },
      },
      { $set: { status: PaymentStatus.COMPLETED, paidAt: new Date() } },
      { returnDocument: 'after' },
    );
    if (settled) {
      this.logger.log(`Payment ${settled.transactionNumber} settled`);
      await this.afterSettlement(settled);
    }
    return settled;
  }

  /**
   * Unlocks the paid itinerary. Idempotent and safe to repeat, so a completed payment whose itinerary was left
   * locked (the process stopped between the two writes) is repaired the next time the payment is read.
   */
  private async unlockItinerary(
    transaction: PaymentTransactionDocument,
  ): Promise<void> {
    if (!transaction.itineraryId) {
      return;
    }
    await this.itineraryModel.updateOne(
      {
        _id: transaction.itineraryId,
        status: { $in: [ItineraryStatus.DRAFT, ItineraryStatus.SAVED] },
      },
      { $set: { status: ItineraryStatus.UNLOCKED } },
    );
  }

  private async afterSettlement(
    transaction: PaymentTransactionDocument,
  ): Promise<void> {
    await this.unlockItinerary(transaction);

    if (
      !isAppsOnlyPurchase(transaction.sectionKeys) &&
      // A several-city calculation has no saved plan to send.
      !transaction.sectionKeys?.some((key) =>
        key.startsWith(MULTI_CITY_KEY_PREFIX),
      ) &&
      (await this.settings.getEffective()).emailEnabled &&
      transaction.customerEmail
    ) {
      const snapshot = transaction.planSnapshot ?? {};
      try {
        await this.emailService.sendItineraryEmail({
          toEmail: transaction.customerEmail,
          planTitle: transaction.items[0]?.name ?? DEFAULT_TITLE,
          destinationName: String(snapshot.destinationName ?? ''),
          daysCount: Number(snapshot.daysCount ?? 0),
          nightsCount: Number(snapshot.nightsCount ?? 0),
          travelersCount: Number(snapshot.travelersCount ?? 1),
          roomsCount: Number(snapshot.roomsCount ?? 1),
          grandTotalCost: Number(snapshot.grandTotalCost ?? 0),
          invoiceNumber: transaction.invoiceNumber,
          transactionNumber: transaction.transactionNumber,
        });
      } catch (err) {
        this.logger.error(
          `Itinerary email failed for ${transaction.transactionNumber}: ${String(err)}`,
        );
      }
    }
  }

  /**
   * Returns a pending invoice that can be handed back to the payer. A stale one is first re-checked
   * with QPay (the payer may have paid after the modal closed): if paid it is settled and returned,
   * otherwise it is expired so a fresh invoice can be created.
   */
  private async reuseOrExpirePending(
    dedupeKey: string,
    isCurrent: (pending: PaymentTransactionDocument) => boolean,
  ): Promise<PaymentTransactionDocument | null> {
    const pending = await this.paymentModel.findOne({
      dedupeKey,
      status: PaymentStatus.PENDING,
    });
    if (!pending) {
      return null;
    }
    const age = Date.now() - (pending.createdAt?.getTime() ?? 0);
    if (age < INVOICE_REUSE_WINDOW_MS && isCurrent(pending)) {
      return pending;
    }
    const result = await this.verifyTransaction(pending, false);
    if (result.verified) {
      return this.paymentModel.findById(pending._id);
    }
    await this.paymentModel.updateOne(
      { _id: pending._id, status: PaymentStatus.PENDING },
      { $set: { status: PaymentStatus.EXPIRED } },
    );
    await this.cancelAtQpay([pending]);
    return null;
  }

  private toVerification(
    transaction: PaymentTransactionDocument,
  ): PaymentVerificationResult {
    return {
      verified: transaction.status === PaymentStatus.COMPLETED,
      transactionNumber: transaction.transactionNumber,
      status: transaction.status,
      expiresAt: invoiceExpiresAt(transaction).toISOString(),
      ...(transaction.paidAt
        ? { paidAt: transaction.paidAt.toISOString() }
        : {}),
    };
  }

  private toInvoiceResult(
    transaction: PaymentTransactionDocument,
  ): QPayInvoiceResult {
    return {
      transactionId: transaction._id as Types.ObjectId,
      transactionNumber: transaction.transactionNumber,
      invoiceNumber: transaction.invoiceNumber,
      expiresAt: invoiceExpiresAt(transaction).toISOString(),
      amount: transaction.amount,
      // Invoices created before pricing plans existed carry no breakdown: they had no discount.
      baseAmount: transaction.baseAmount ?? transaction.amount,
      discountAmount: transaction.discountAmount ?? 0,
      discountName: transaction.discountName ?? null,
      currency: transaction.currency,
      ...(transaction.method === PaymentMethod.FREE ? { free: true } : {}),
      ...(transaction.sections ? { sections: transaction.sections } : {}),
      qpayInvoice: {
        invoiceId: transaction.qpayInvoiceId ?? '',
        qrText: transaction.qpayQrText ?? '',
        qrImage: transaction.qpayQrImage ?? '',
        qPayShortUrl: transaction.qpayShortUrl ?? '',
        urls: transaction.qpayUrls ?? [],
      },
    };
  }
}

/** The quote for only the chosen parts of the plan; the discount shrinks with the price. */
function scaleQuote(
  quote: PriceQuote,
  sections: readonly PaidSection[],
): PriceQuote {
  const basePrice = Math.round(
    (quote.basePrice * sectionsShare(sections)) / 100,
  );
  const finalPrice = scaleToSections(quote.finalPrice, sections);
  return {
    ...quote,
    basePrice,
    finalPrice,
    discountAmount: Math.max(0, basePrice - finalPrice),
  };
}

/** Snapshot fields that belong to one part of the plan: they are kept only when that part was paid for. */
const SECTION_SNAPSHOT_KEYS: Readonly<
  Record<'hotel' | 'route' | 'attractions', readonly string[]>
> = {
  hotel: [
    'hotelTitle',
    'hotelPricePerNight',
    'hotelTotalCost',
    'roomsCount',
    'foodLevel',
    'dailyFoodCost',
    'foodTotalCost',
  ],
  route: ['transportTitle', 'transportPricePerPerson', 'transportTotalCost'],
  attractions: ['attractions', 'attractionsCount', 'attractionsTotalCost'],
};
/** Totals reveal every part's price, so they are kept only when all three core parts were paid for. */
const TOTAL_SNAPSHOT_KEYS = ['grandTotalCost', 'perPersonCost'] as const;

/**
 * The server decides what was paid for: the snapshot carries the paid parts, nothing that belongs to an unpaid
 * part (so its prices stay hidden), and club details only with the clubs part.
 */
function withPaidSections(
  snapshot: Record<string, unknown> | undefined,
  sections: readonly PaidSection[],
): Record<string, unknown> {
  const kept: Record<string, unknown> = { ...snapshot };
  for (const [section, keys] of Object.entries(SECTION_SNAPSHOT_KEYS)) {
    if (!sections.includes(section as PaidSection))
      for (const key of keys) delete kept[key];
  }
  if (
    !(['hotel', 'route', 'attractions'] as const).every((section) =>
      sections.includes(section),
    )
  ) {
    for (const key of TOTAL_SNAPSHOT_KEYS) delete kept[key];
  }
  const { clubs, ...rest } = kept;
  return {
    ...rest,
    paidSections: [...sections],
    ...(sections.includes('clubs') && clubs ? { clubs } : {}),
  };
}
