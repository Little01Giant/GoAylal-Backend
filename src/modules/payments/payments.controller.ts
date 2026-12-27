import {
  Controller,
  Post,
  Get,
  Body,
  Header,
  Param,
  Query,
  UseGuards,
  HttpCode,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBearerAuth,
} from '@nestjs/swagger';
import {
  PaymentsService,
  type QPayInvoiceResult,
  type PaymentVerificationResult,
  type PaymentHistoryItemDto,
  type SectionQuoteResult,
} from './payments.service.js';
import type { CityExtras } from '../destinations/destination-city.types.js';
import { CreateQPayInvoiceDto } from './dto/create-qpay-invoice.dto.js';
import { CreateAppsInvoiceDto } from './dto/create-apps-invoice.dto.js';
import { CreateMultiCityInvoiceDto } from './dto/create-multi-city-invoice.dto.js';
import { QPayCallbackDto, VerifyPaymentDto } from './dto/verify-payment.dto.js';
import type { PaymentTransaction } from './schemas/payment-transaction.schema.js';
import type { Types } from 'mongoose';
import {
  JwtAuthGuard,
  OptionalJwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import {
  RateLimit,
  RateLimitGuard,
} from '../../common/guards/rate-limit.guard.js';
import { requireUser } from '../../common/utils/require-user.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';

@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('qpay/create-invoice')
  @UseGuards(OptionalJwtAuthGuard, RateLimitGuard)
  @RateLimit(10)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'QPay нэхэмжлэх үүсгэж QR код авах',
    description:
      'Дүнг сервер тодорхойлно (client-ийн дүнг үл тооцно). Нэвтэрсэн хэрэглэгч зөвхөн өөрийн хөтөлбөрт нэхэмжлэх үүсгэнэ. Нэвтрээгүй хэрэглэгч зөвхөн GUEST_CHECKOUT_ENABLED үед (түр хугацаанд).',
  })
  @ApiResponse({ status: 201, description: 'QPay нэхэмжлэх амжилттай үүслээ.' })
  @ApiResponse({
    status: 401,
    description: 'Нэвтрээгүй хэрэглэгчийн төлбөр идэвхгүй байна.',
  })
  async createInvoice(
    @Body() dto: CreateQPayInvoiceDto,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ): Promise<QPayInvoiceResult> {
    return this.paymentsService.createQPayInvoice(dto, user);
  }

  @Post('apps/create-invoice')
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit(10)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Нэг улсын аяллын аппын зааврыг нээх QPay нэхэмжлэх (үнийг сервер тогтооно)',
  })
  async createAppsInvoice(
    @Body() dto: CreateAppsInvoiceDto,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ): Promise<QPayInvoiceResult> {
    return this.paymentsService.createAppsInvoice(
      dto.country,
      requireUser(user),
    );
  }

  @Get('apps/price')
  // Public and not counted per address: the site's own server asks it for every visitor.
  @Header('Cache-Control', 'public, max-age=60')
  @ApiOperation({ summary: 'Нэг улсын аяллын аппын заавар нээх үнэ' })
  async appsPrice(): Promise<{ amount: number; currency: 'MNT' }> {
    return this.paymentsService.appsPrice();
  }

  @Get('apps/access')
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  // The site's own server asks this for its visitors, so an address limit would be shared by all of them.
  @RateLimit(120, 60_000, { perUser: true })
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Хэрэглэгчийн төлбөр төлж нээсэн аппын зааврын улсууд',
  })
  async appsAccess(
    @CurrentUser() user: AuthenticatedUser | undefined,
  ): Promise<{ countries: string[] }> {
    return {
      countries: await this.paymentsService.appCountriesFor(requireUser(user)),
    };
  }

  @Post('multi-city/create-invoice')
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit(10)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Олон хотын аяллын тооцоог нээх QPay нэхэмжлэх (үнийг сервер тогтооно)',
  })
  async createMultiCityInvoice(
    @Body() dto: CreateMultiCityInvoiceDto,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ): Promise<QPayInvoiceResult> {
    return this.paymentsService.createMultiCityInvoice(
      dto.cities,
      requireUser(user),
      dto.sights ?? [],
      dto.plan,
    );
  }

  @Post('multi-city/paid-plan')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit(120)
  @Header('Cache-Control', 'private, no-store')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Яг ийм аяллыг (сонголт, үнэ нь өөрчлөгдөөгүй) энэ хэрэглэгч төлсөн бол тэр төлөвлөгөөний дугаар',
  })
  async paidMultiCityPlan(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateMultiCityInvoiceDto,
  ): Promise<{ paymentId: string | null }> {
    return {
      paymentId: await this.paymentsService.paidMultiCityPlan(
        dto.cities,
        requireUser(user),
        dto.sights,
        dto.plan,
      ),
    };
  }

  @Get('multi-city/access')
  @UseGuards(RateLimitGuard)
  @RateLimit(120)
  @ApiOperation({
    summary: 'Олон хотын тооцооны үнэ',
  })
  multiCityAccess(
    @Query('cities') cities?: string,
    @Query('sights') sights?: string,
  ): {
    amount: number;
    prices: number[];
    currency: 'MNT';
  } {
    const keys =
      typeof cities === 'string'
        ? cities.split(',').filter(Boolean).slice(0, 12)
        : [];
    return this.paymentsService.multiCityAccess(
      keys,
      typeof sights === 'string'
        ? sights.split(',').filter(Boolean).slice(0, 12)
        : [],
    );
  }

  @Get('city-extras/:cityKey')
  @UseGuards(OptionalJwtAuthGuard, RateLimitGuard)
  @RateLimit(120)
  @Header('Cache-Control', 'private, no-store')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Хотын club, shopping мэдээлэл: зөвхөн төлбөр төлсөн хүн, үнэгүй бэлэн аялал, админ авна',
  })
  async cityExtras(
    @Param('cityKey') cityKey: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query('trip') trip?: string,
  ): Promise<CityExtras> {
    return this.paymentsService.cityExtras(
      cityKey,
      user,
      typeof trip === 'string' ? trip : undefined,
    );
  }

  @Get('section-prices')
  @UseGuards(RateLimitGuard)
  @RateLimit(60)
  @ApiOperation({
    summary:
      'Төлөвлөгөөний хэсэг бүрийн үнэ, сонгосон хэсгүүдийн нийлбэр (нийтэд нээлттэй)',
  })
  async sectionPrices(
    @Query('sections') sections?: string,
  ): Promise<SectionQuoteResult> {
    return this.paymentsService.quoteSections(
      sections ? sections.split(',').slice(0, 8) : undefined,
    );
  }

  @Post('qpay/callback')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  @RateLimit(60)
  @ApiOperation({
    summary: 'QPay Webhook хүлээн авах (QPay-аар дахин баталгаажуулна)',
  })
  @ApiResponse({ status: 200, description: 'Webhook боловсруулагдлаа.' })
  async qpayCallback(
    @Body() body: QPayCallbackDto,
    @Query('qpay_payment_id') queryPaymentId?: string,
    @Query('payment_id') queryOwnId?: string,
  ): Promise<{
    received: boolean;
    verified: boolean;
    transactionNumber: string;
  }> {
    return this.paymentsService.handleCallback(
      body.payment_id ?? queryOwnId ?? queryPaymentId,
    );
  }

  /** The base callback URL may also be called with GET and `?payment_id=<our id>`, the form in QPay's own example. */
  @Get('qpay/callback')
  @UseGuards(RateLimitGuard)
  @RateLimit(60)
  @ApiOperation({
    summary:
      'QPay Webhook (GET, ?payment_id=<манай дугаар>): POST-тэй ижил боловсруулалт',
  })
  @ApiResponse({ status: 200, description: 'Webhook боловсруулагдлаа.' })
  async qpayCallbackGet(
    @Query('payment_id') queryOwnId?: string,
    @Query('qpay_payment_id') queryPaymentId?: string,
  ): Promise<{
    received: boolean;
    verified: boolean;
    transactionNumber: string;
  }> {
    return this.paymentsService.handleCallback(queryOwnId ?? queryPaymentId);
  }

  @Post('qpay/callback/:invoiceNumber')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  @RateLimit(60)
  @ApiOperation({
    summary:
      'QPay Webhook (нэхэмжлэх тус бүрийн хаяг): QPay-ийн агуулгад итгэхгүй, QPay-аар дахин баталгаажуулна',
  })
  @ApiParam({
    name: 'invoiceNumber',
    description: 'Манай нэхэмжлэхийн дугаар (INV-...)',
  })
  @ApiResponse({ status: 200, description: 'Webhook боловсруулагдлаа.' })
  async qpayInvoiceCallbackPost(
    @Param('invoiceNumber') invoiceNumber: string,
  ): Promise<{
    received: boolean;
    verified: boolean;
    transactionNumber: string;
  }> {
    return this.paymentsService.handleInvoiceCallback(invoiceNumber);
  }

  /** QPay may call the callback URL with GET; the handling is identical. */
  @Get('qpay/callback/:invoiceNumber')
  @UseGuards(RateLimitGuard)
  @RateLimit(60)
  @ApiOperation({
    summary: 'QPay Webhook (GET хэлбэр): POST-тэй ижил боловсруулалт',
  })
  @ApiParam({
    name: 'invoiceNumber',
    description: 'Манай нэхэмжлэхийн дугаар (INV-...)',
  })
  @ApiResponse({ status: 200, description: 'Webhook боловсруулагдлаа.' })
  async qpayInvoiceCallbackGet(
    @Param('invoiceNumber') invoiceNumber: string,
  ): Promise<{
    received: boolean;
    verified: boolean;
    transactionNumber: string;
  }> {
    return this.paymentsService.handleInvoiceCallback(invoiceNumber);
  }

  @Get('status/:transactionId')
  @UseGuards(RateLimitGuard)
  @RateLimit(120)
  @ApiOperation({
    summary: 'Төлбөрийн төлөв (хуудасны шалгалтад): QPay-г зөвхөн хааяа асууна',
    description:
      'Манай бүртгэлээс уншина. Нэхэмжлэхийн хугацаа (expiresAt) дуустал QPay-аас асуухгүй (QPAY_STATUS_CHECK_INTERVAL_S > 0 үед тэр хугацаанд нэг л удаа асууна). Хугацаа дуусмагц QPay-г нэг удаа шалгаад төлөгдөөгүй бол expired болгоно.',
  })
  @ApiParam({
    name: 'transactionId',
    description:
      'Гүйлгээний ID (ObjectId). Дараалсан TRX-/INV- дугаар хүлээн авахгүй.',
  })
  @ApiResponse({
    status: 200,
    description: 'Төлбөрийн төлөв: status, verified, expiresAt, paidAt',
  })
  async getPaymentStatus(
    @Param('transactionId') transactionId: string,
  ): Promise<PaymentVerificationResult> {
    return this.paymentsService.getPaymentStatus(transactionId);
  }

  @Post('verify/:transactionId')
  @HttpCode(200)
  @UseGuards(RateLimitGuard)
  @RateLimit(60)
  @ApiOperation({
    summary:
      'Төлбөр баталгаажуулах (зөвхөн QPay баталгаажуулсан үед settle хийнэ)',
  })
  @ApiParam({
    name: 'transactionId',
    description:
      'Гүйлгээний ID (ObjectId). Дараалсан TRX-/INV- дугаар хүлээн авахгүй.',
  })
  @ApiResponse({
    status: 200,
    description: 'Төлбөрийн баталгаажуулалтын хариу',
  })
  async verifyPayment(
    @Param('transactionId') transactionId: string,
    @Body() body: VerifyPaymentDto,
  ): Promise<PaymentVerificationResult> {
    return this.paymentsService.verifyPaymentById(transactionId, {
      simulate: body.simulate === true,
    });
  }

  @Post('paid-sections')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit(60)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Хэрэглэгч яг ижил сонголттой төлөвлөгөөг өмнө гаргаж байсан эсэх (аль хэсгийг, аль төлбөрөөр)',
  })
  async paidSections(
    @Body() body: { planSnapshot?: unknown },
    @CurrentUser() user: AuthenticatedUser | undefined,
  ): Promise<{ sections: string[]; paymentId: string | null }> {
    return this.paymentsService.previousPlanFor(
      body?.planSnapshot,
      requireUser(user),
    );
  }

  @Get('my')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Хэрэглэгчийн төлбөрийн түүх авах' })
  @ApiResponse({ status: 200, description: 'Төлбөрийн түүхийн жагсаалт' })
  async getMyPayments(
    @CurrentUser() user: AuthenticatedUser | undefined,
  ): Promise<PaymentHistoryItemDto[]> {
    return this.paymentsService.findUserPayments(requireUser(user));
  }

  @Get('receipt/:transactionId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Цахим баримт харах (зөвхөн эзэмшигч / админ)' })
  @ApiParam({
    name: 'transactionId',
    description: 'Гүйлгээний ID эсвэл дугаар',
  })
  @ApiResponse({ status: 200, description: 'Цахим баримт амжилттай олдлоо.' })
  async getReceipt(
    @Param('transactionId') transactionId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ): Promise<PaymentTransaction & { _id: Types.ObjectId }> {
    return this.paymentsService.getReceipt(transactionId, requireUser(user));
  }
}
