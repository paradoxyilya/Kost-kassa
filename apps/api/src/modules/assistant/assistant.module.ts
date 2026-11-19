import { Module } from "@nestjs/common";
import { AssistantController } from "./assistant.controller";
import { AssistantLlm } from "./assistant-llm";
import { AssistantService } from "./assistant.service";
import { SupportService } from "./support.service";

/** ИИ-помощник: чат со стримингом ответов, история диалогов, лимиты, вызов оператора. Настройки — в админ-панели. */
@Module({
  controllers: [AssistantController],
  providers: [AssistantService, AssistantLlm, SupportService],
  exports: [AssistantLlm, SupportService],
})
export class AssistantModule {}
