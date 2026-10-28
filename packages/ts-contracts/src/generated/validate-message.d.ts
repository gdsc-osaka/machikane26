// このファイルは自動生成。直接編集しない。
// 元: packages/protocol/schemas/*.schema.json
// 再生成: npm run generate --workspace @machikane26/ts-contracts

export interface ValidationError {
  instancePath: string;
  schemaPath: string;
  keyword: string;
  message?: string;
}

/** websocket-message.schema.json による検証。失敗時は validate.errors に理由が入る。 */
declare const validate: ((data: unknown) => boolean) & {
  errors?: ValidationError[] | null;
};
export default validate;
