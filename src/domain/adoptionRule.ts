/**
 * 写真の採用に必要な賛成数を返す（提案者を除くメンバーの厳密過半数）。
 *
 * @param reviewerCount ピック作成時点の、提案者を除くメンバー数
 */
export function requiredApprovals(reviewerCount: number): number {
  if (!Number.isInteger(reviewerCount) || reviewerCount < 0) {
    throw new RangeError("メンバー数は0以上の整数で指定してください");
  }
  // 1人だけのアルバムでは、賛成なしで採用できる
  if (reviewerCount === 0) return 0;
  return Math.floor(reviewerCount / 2) + 1;
}

/** 賛成数が採用に必要な数に達しているかを返す。 */
export function canBeAdopted(
  approvalCount: number,
  reviewerCount: number,
): boolean {
  return approvalCount >= requiredApprovals(reviewerCount);
}
