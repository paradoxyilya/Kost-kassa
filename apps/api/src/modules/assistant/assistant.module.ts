import { Module } from "@nestjs/common";
import { AssistantController } from "./assistant.controller";
import { AssistantLlm } from "./assistant-llm";
import { AssistantService } from "./assistant.service";
import { SupportService } from "./support.service";

// помощник: чат со стримом, история, лимиты, вызов оператора. настройки в админке
@Module({
  controllers: [AssistantController],
  providers: [AssistantService, AssistantLlm, SupportService],
  exports: [AssistantLlm, SupportService],
})
export class AssistantModule {}
