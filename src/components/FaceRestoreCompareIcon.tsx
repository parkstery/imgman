import React, { useId } from 'react';

interface FaceRestoreCompareIconProps {
  className?: string;
}

/**
 * 이미지 비교 워크스페이스 아이콘.
 *
 * 의미: 실루엣(머리+어깨)을 세로로 반분해
 * - 왼쪽: 흐릿하게 = 복원 전(저해상도/날것의 얼굴)
 * - 오른쪽: 또렷하게 = 복원 후(선명해진 얼굴)
 *
 * 필터/클립 경로 id가 중복되지 않도록 useId로 고유한 id를 만든다.
 */
export const FaceRestoreCompareIcon: React.FC<FaceRestoreCompareIconProps> = ({
  className = 'w-6 h-6',
}) => {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const clipLeft = `frc-left-${uid}`;
  const clipRight = `frc-right-${uid}`;
  const blurId = `frc-blur-${uid}`;

  /* 머리 + 어깨 실루엣 (오른쪽 절반이 선명하게 보이도록 x=12 에서 분할) */
  const silhouette = (
    <>
      <circle cx="12" cy="7.8" r="5.1" />
      <path d="M12 11.4c-5.2 0-9.4 4-9.4 8.9V23h18.8v-2.7c0-4.9-4.2-8.9-9.4-8.9z" />
    </>
  );

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipLeft}>
          <rect x="0" y="0" width="12" height="24" />
        </clipPath>
        <clipPath id={clipRight}>
          <rect x="12" y="0" width="12" height="24" />
        </clipPath>
        <filter
          id={blurId}
          x="-40%"
          y="-40%"
          width="180%"
          height="180%"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="2.8" />
        </filter>
      </defs>

      {/* 왼쪽: 복원 전 — 흐릿하게 */}
      <g clipPath={`url(#${clipLeft})`} opacity="0.6">
        <g filter={`url(#${blurId})`}>{silhouette}</g>
      </g>

      {/* 오른쪽: 복원 후 — 선명하게 */}
      <g clipPath={`url(#${clipRight})`}>{silhouette}</g>

      {/* 좌우 경계 구분선 */}
      <rect x="11.5" y="1.4" width="1" height="21.2" opacity="0.95" />
    </svg>
  );
};
