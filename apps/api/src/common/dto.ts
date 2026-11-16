import { createZodDto } from "nestjs-zod";
import * as s from "@kassa/shared";

// DTO строятся из общих Zod-схем: одна и та же проверка в форме и на сервере, из неё же — OpenAPI.
export class RequestCodeDto extends createZodDto(s.requestCodeSchema) {}
export class VerifyCodeDto extends createZodDto(s.verifyCodeSchema) {}
export class TwoFactorLoginDto extends createZodDto(s.twoFactorLoginSchema) {}
export class TotpCodeDto extends createZodDto(s.totpCodeSchema) {}
export class RefreshDto extends createZodDto(s.refreshSchema) {}
export class SwitchOrganizationDto extends createZodDto(s.switchOrganizationSchema) {}
export class PasswordLoginDto extends createZodDto(s.passwordLoginSchema) {}
export class SetPasswordDto extends createZodDto(s.setPasswordSchema) {}
export class CreateOrganizationDto extends createZodDto(s.createOrganizationSchema) {}
export class UpdateOrganizationDto extends createZodDto(s.updateOrganizationSchema) {}
export class BranchDto extends createZodDto(s.branchSchema) {}
export class RoleDto extends createZodDto(s.roleSchema) {}
export class InviteStaffDto extends createZodDto(s.inviteStaffSchema) {}
export class UpdateStaffDto extends createZodDto(s.updateStaffSchema) {}
