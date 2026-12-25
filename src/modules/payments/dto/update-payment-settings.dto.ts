import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
import { MAX_PLAN_PRICE_MNT, MIN_PAYABLE_MNT } from '../../pricing/pricing.constants.js';

/** A value sets the dashboard override; `null` removes it so the environment value applies again. */
export class UpdatePaymentSettingsDto {
  @ApiPropertyOptional({ nullable: true, description: 'Нэвтрээгүй хэрэглэгч төлбөр хийж болох эсэх' })
  @IsOptional()
  @IsBoolean()
  guestCheckoutEnabled?: boolean | null;

  @ApiPropertyOptional({ nullable: true, description: 'Төлбөрийн дараа хөтөлбөрийг и-мэйлээр илгээх эсэх' })
  @IsOptional()
  @IsBoolean()
  emailEnabled?: boolean | null;

  @ApiPropertyOptional({ nullable: true, description: 'Нэг улсын аяллын аппын зааврын үнэ, ₮' })
  @IsOptional()
  @IsInt()
  @Min(MIN_PAYABLE_MNT)
  @Max(MAX_PLAN_PRICE_MNT)
  appsFeeMnt?: number | null;
}
