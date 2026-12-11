(function (root) {
  "use strict";

  const MAX_MESSAGE_CODE_POINTS = 8_000;
  const PAYLOAD_CHUNK_CODE_POINTS = 7_000;
  const NEXT_PART_ACKNOWLEDGEMENT = "Жду следующую часть";

  function prepareAutoTransferParts(resultBlock) {
    if (typeof resultBlock !== "string" || resultBlock.length === 0) {
      throw new TypeError("resultBlock must be a non-empty string");
    }

    const characters = Array.from(resultBlock);
    const total = Math.ceil(characters.length / PAYLOAD_CHUNK_CODE_POINTS);
    const parts = [];

    for (let index = 0; index < total; index += 1) {
      const payload = characters
        .slice(index * PAYLOAD_CHUNK_CODE_POINTS, (index + 1) * PAYLOAD_CHUNK_CODE_POINTS)
        .join("");
      const marker = "CLBPC-OUTPUT-PART | " + (index + 1) + "/" + total;
      const prefix = index === 0
        ? "CLBPC: Я автоматически передам полный вывод терминала в " + total +
          " последовательных частях. Не анализируй и не пересказывай данные до получения последней части. " +
          "После каждой части, кроме последней, ответь отдельным сообщением строго: «" +
          NEXT_PART_ACKNOWLEDGEMENT + "». Не начинай анализ, пока не получишь часть " + total +
          "/" + total + ". После последней части восстанови исходный CLB-RESULT в точном порядке и только затем анализируй его.\n\n"
        : "";
      const text = prefix + marker + "\n" + payload;

      if (Array.from(text).length > MAX_MESSAGE_CODE_POINTS) {
        throw new Error("Generated output part exceeds the 8,000-character message limit");
      }

      parts.push(Object.freeze({ index: index + 1, total, marker, payload, text }));
    }

    return parts;
  }

  function isNextPartAcknowledgement(text) {
    if (typeof text !== "string") return false;
    const normalized = text.trim().replace(/[.!…]+$/u, "").trim().toLocaleLowerCase();
    return normalized === NEXT_PART_ACKNOWLEDGEMENT.toLocaleLowerCase();
  }

  root.ClbResultTransfer = Object.freeze({
    MAX_MESSAGE_CODE_POINTS,
    PAYLOAD_CHUNK_CODE_POINTS,
    NEXT_PART_ACKNOWLEDGEMENT,
    prepareAutoTransferParts,
    isNextPartAcknowledgement
  });
})(globalThis);
