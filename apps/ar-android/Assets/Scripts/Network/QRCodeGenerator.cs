using System;
using System.Collections.Generic;
using UnityEngine;

namespace Network
{
    /// <summary>
    /// 純粋 C# 実装の ISO/IEC 18004 規格準拠 QR コードジェネレーター
    /// 外部ライブラリに依存せず、URL 文字列から規格準拠の QR コード Texture2D を即時生成する。
    /// Reed-Solomon 誤り訂正、ブロック分割・インターリーブ、全アライメントパターン、最適マスキング、BCH(15,5)フォーマット情報を完全サポート。
    /// </summary>
    public static class QRCodeGenerator
    {
        public static Texture2D GenerateQRCodeTexture(string text, int pixelSize = 256)
        {
            if (string.IsNullOrEmpty(text)) text = " ";

            var qr = PureQrEncoder.EncodeText(text, PureQrEncoder.EccLevel.M);
            int size = qr.Size;

            var texture = new Texture2D(pixelSize, pixelSize, TextureFormat.RGBA32, false);
            texture.filterMode = FilterMode.Point;

            Color[] colors = new Color[pixelSize * pixelSize];
            Color black = Color.black;
            Color white = Color.white;

            for (int i = 0; i < colors.Length; i++)
            {
                colors[i] = white;
            }

            // ISO/IEC 18004 規格準拠のクワイエットゾーン (最低4モジュール)
            const int quietZone = 4;
            int totalModules = size + (quietZone * 2);
            int scale = Mathf.Max(1, pixelSize / totalModules);
            int offsetX = (pixelSize - (totalModules * scale)) / 2 + (quietZone * scale);
            int offsetY = (pixelSize - (totalModules * scale)) / 2 + (quietZone * scale);

            for (int r = 0; r < size; r++)
            {
                for (int c = 0; c < size; c++)
                {
                    // Unity の Texture2D は下端が y=0 なので上下反転して描画
                    Color col = qr.GetModule(r, c) ? black : white;
                    int targetY = size - 1 - r;

                    for (int dy = 0; dy < scale; dy++)
                    {
                        for (int dx = 0; dx < scale; dx++)
                        {
                            int px = offsetX + c * scale + dx;
                            int py = offsetY + targetY * scale + dy;
                            if (px >= 0 && px < pixelSize && py >= 0 && py < pixelSize)
                            {
                                colors[py * pixelSize + px] = col;
                            }
                        }
                    }
                }
            }

            texture.SetPixels(colors);
            texture.Apply();
            return texture;
        }

        #region Core Standard Compliant QR Code Engine (ISO/IEC 18004)

        public class PureQrEncoder
        {
            public enum EccLevel { L = 0, M = 1, Q = 2, H = 3 }

            public int Version { get; }
            public int Size { get; }
            public EccLevel Level { get; }
            public int BestMask { get; }

            private readonly bool[,] modules;

            public bool GetModule(int row, int col) => modules[row, col];

            private PureQrEncoder(int version, EccLevel level, bool[,] finalModules, int bestMask)
            {
                Version = version;
                Level = level;
                Size = version * 4 + 17;
                modules = finalModules;
                BestMask = bestMask;
            }

            public static PureQrEncoder EncodeText(string text, EccLevel level = EccLevel.M)
            {
                byte[] rawData = System.Text.Encoding.UTF8.GetBytes(text);
                int eclOrdinal = (int)level;

                // 1. 最小バージョンの探索
                int ver = 1;
                for (; ver <= 40; ver++)
                {
                    int total = TOTAL_CODEWORDS_TABLE[ver];
                    int ec = EC_CODEWORDS_TABLE[(ver - 1) * 4 + eclOrdinal];
                    int vCapBits = (total - ec) * 8;
                    int ccb = (ver < 10) ? 8 : 16;
                    if (4 + ccb + rawData.Length * 8 <= vCapBits) break;
                }

                if (ver > 40)
                {
                    throw new ArgumentException($"Data is too large for QR Code: {rawData.Length} bytes");
                }

                int totalCodewords = TOTAL_CODEWORDS_TABLE[ver];
                int ecTotalCodewords = EC_CODEWORDS_TABLE[(ver - 1) * 4 + eclOrdinal];
                int dataTotalCodewords = totalCodewords - ecTotalCodewords;
                int dataCapBits = dataTotalCodewords * 8;

                // 2. ビット列の構築 (Byte Mode 0100 + 文字長 + データ + 終端 + パディング)
                var bits = new List<bool>(dataCapBits);
                bits.Add(false); bits.Add(true); bits.Add(false); bits.Add(false); // 0100 Byte Mode

                int charCountBits = (ver < 10) ? 8 : 16;
                int rawLen = rawData.Length;
                for (int i = charCountBits - 1; i >= 0; i--) bits.Add(((rawLen >> i) & 1) == 1);

                foreach (byte b in rawData)
                {
                    for (int i = 7; i >= 0; i--) bits.Add(((b >> i) & 1) == 1);
                }

                for (int i = 0; i < 4 && bits.Count < dataCapBits; i++) bits.Add(false);
                while (bits.Count % 8 != 0) bits.Add(false);

                byte[] padBytes = { 0xEC, 0x11 };
                int padIdx = 0;
                while (bits.Count < dataCapBits)
                {
                    byte pb = padBytes[padIdx++ % 2];
                    for (int i = 7; i >= 0; i--) bits.Add(((pb >> i) & 1) == 1);
                }

                byte[] dataCodewords = new byte[dataTotalCodewords];
                for (int i = 0; i < dataTotalCodewords; i++)
                {
                    byte b = 0;
                    for (int j = 0; j < 8; j++) b = (byte)((b << 1) | (bits[i * 8 + j] ? 1 : 0));
                    dataCodewords[i] = b;
                }

                // 3. ブロック分割と Reed-Solomon 誤り訂正コード語の生成
                int ecTotalBlocks = EC_BLOCKS_TABLE[(ver - 1) * 4 + eclOrdinal];
                int blocksInGroup2 = totalCodewords % ecTotalBlocks;
                int blocksInGroup1 = ecTotalBlocks - blocksInGroup2;
                int totalCodewordsInGroup1 = totalCodewords / ecTotalBlocks;
                int dataCodewordsInGroup1 = dataTotalCodewords / ecTotalBlocks;
                int dataCodewordsInGroup2 = dataCodewordsInGroup1 + 1;
                int ecCount = totalCodewordsInGroup1 - dataCodewordsInGroup1;

                int offset = 0;
                var dcData = new byte[ecTotalBlocks][];
                var ecData = new byte[ecTotalBlocks][];
                int maxDataSize = 0;

                for (int b = 0; b < ecTotalBlocks; b++)
                {
                    int dataSize = (b < blocksInGroup1) ? dataCodewordsInGroup1 : dataCodewordsInGroup2;
                    var block = new byte[dataSize];
                    Array.Copy(dataCodewords, offset, block, 0, dataSize);
                    offset += dataSize;

                    dcData[b] = block;
                    ecData[b] = RsEncode(block, ecCount);
                    if (dataSize > maxDataSize) maxDataSize = dataSize;
                }

                // 4. データ・ECCコード語のインターリーブ
                byte[] allCodewords = new byte[totalCodewords];
                int allIdx = 0;
                for (int i = 0; i < maxDataSize; i++)
                {
                    for (int r = 0; r < ecTotalBlocks; r++)
                    {
                        if (i < dcData[r].Length) allCodewords[allIdx++] = dcData[r][i];
                    }
                }
                for (int i = 0; i < ecCount; i++)
                {
                    for (int r = 0; r < ecTotalBlocks; r++)
                    {
                        allCodewords[allIdx++] = ecData[r][i];
                    }
                }

                // 5. シンボルマトリクスの構築
                int size = ver * 4 + 17;
                bool[,] modules = new bool[size, size];
                bool[,] isReserved = new bool[size, size];

                void SetMod(int r, int c, bool val)
                {
                    modules[r, c] = val;
                    isReserved[r, c] = true;
                }

                // 5.1 ファインダーパターン (3隅)
                void DrawFinder(int row, int col)
                {
                    for (int r = -1; r <= 7; r++)
                    {
                        if (row + r < 0 || row + r >= size) continue;
                        for (int c = -1; c <= 7; c++)
                        {
                            if (col + c < 0 || col + c >= size) continue;
                            if ((r >= 0 && r <= 6 && (c == 0 || c == 6)) ||
                                (c >= 0 && c <= 6 && (r == 0 || r == 6)) ||
                                (r >= 2 && r <= 4 && c >= 2 && c <= 4))
                            {
                                SetMod(row + r, col + c, true);
                            }
                            else
                            {
                                SetMod(row + r, col + c, false);
                            }
                        }
                    }
                }
                DrawFinder(0, 0);
                DrawFinder(0, size - 7);
                DrawFinder(size - 7, 0);

                // 5.2 タイミングパターン
                for (int r = 8; r < size - 8; r++)
                {
                    SetMod(r, 6, r % 2 == 0);
                    SetMod(6, r, r % 2 == 0);
                }

                // 5.3 アライメントパターン (Version >= 2)
                int[] alignCoords = GetAlignmentCoords(ver);
                for (int i = 0; i < alignCoords.Length; i++)
                {
                    for (int j = 0; j < alignCoords.Length; j++)
                    {
                        int r = alignCoords[i];
                        int c = alignCoords[j];
                        if ((r == 6 && c == 6) || (r == 6 && c == size - 7) || (r == size - 7 && c == 6)) continue;
                        for (int dr = -2; dr <= 2; dr++)
                        {
                            for (int dc = -2; dc <= 2; dc++)
                            {
                                bool val = (dr == -2 || dr == 2 || dc == -2 || dc == 2 || (dr == 0 && dc == 0));
                                SetMod(r + dr, c + dc, val);
                            }
                        }
                    }
                }

                // 5.4 フォーマット情報予約領域 & ダークモジュール
                for (int i = 0; i < 9; i++) { isReserved[8, i] = true; isReserved[i, 8] = true; }
                for (int i = 0; i < 8; i++) { isReserved[8, size - 1 - i] = true; isReserved[size - 1 - i, 8] = true; }
                SetMod(size - 8, 8, true); // ダークモジュール

                // 5.5 バージョン情報 (Version >= 7)
                if (ver >= 7)
                {
                    int rem = ver;
                    for (int i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >> 11) * 0x1F25);
                    int vbits = (ver << 12) | rem;
                    for (int i = 0; i < 18; i++)
                    {
                        bool b = ((vbits >> i) & 1) == 1;
                        int r = i / 3;
                        int c = i % 3 + size - 11;
                        SetMod(r, c, b);
                        SetMod(c, r, b);
                    }
                }

                // 5.6 データのジグザグ配置 (setupData)
                int inc = -1;
                int currRow = size - 1;
                int bitIndex = 7;
                int byteIndex = 0;

                for (int col = size - 1; col > 0; col -= 2)
                {
                    if (col == 6) col--;
                    while (true)
                    {
                        for (int c = 0; c < 2; c++)
                        {
                            int cCol = col - c;
                            if (!isReserved[currRow, cCol])
                            {
                                bool dark = false;
                                if (byteIndex < allCodewords.Length)
                                {
                                    dark = (((allCodewords[byteIndex] >> bitIndex) & 1) == 1);
                                }
                                modules[currRow, cCol] = dark;
                                bitIndex--;
                                if (bitIndex == -1)
                                {
                                    byteIndex++;
                                    bitIndex = 7;
                                }
                            }
                        }
                        currRow += inc;
                        if (currRow < 0 || size <= currRow)
                        {
                            currRow -= inc;
                            inc = -inc;
                            break;
                        }
                    }
                }

                // 6. 最適マスクの選定と適用
                void ApplyMaskPattern(int mask)
                {
                    for (int r = 0; r < size; r++)
                    {
                        for (int c = 0; c < size; c++)
                        {
                            if (isReserved[r, c]) continue;
                            bool invert = false;
                            switch (mask)
                            {
                                case 0: invert = (r + c) % 2 == 0; break;
                                case 1: invert = r % 2 == 0; break;
                                case 2: invert = c % 3 == 0; break;
                                case 3: invert = (r + c) % 3 == 0; break;
                                case 4: invert = ((r / 2) + (c / 3)) % 2 == 0; break;
                                case 5: invert = ((r * c) % 2) + ((r * c) % 3) == 0; break;
                                case 6: invert = (((r * c) % 2) + ((r * c) % 3)) % 2 == 0; break;
                                case 7: invert = (((r + c) % 2) + ((r * c) % 3)) % 2 == 0; break;
                            }
                            if (invert) modules[r, c] = !modules[r, c];
                        }
                    }
                }

                void DrawFormatBits(int mask)
                {
                    int bits = GetFormatEncodedBits(eclOrdinal, mask);
                    for (int i = 0; i < 15; i++)
                    {
                        bool mod = ((bits >> i) & 1) == 1;
                        if (i < 6) modules[i, 8] = mod;
                        else if (i < 8) modules[i + 1, 8] = mod;
                        else modules[size - 15 + i, 8] = mod;

                        if (i < 8) modules[8, size - i - 1] = mod;
                        else if (i < 9) modules[8, 15 - i - 1 + 1] = mod;
                        else modules[8, 15 - i - 1] = mod;
                    }
                }

                int ComputePenalty()
                {
                    int p = 0;
                    // N1: 行・列の同色5連続
                    for (int r = 0; r < size; r++)
                    {
                        int count = 0;
                        bool last = false;
                        for (int c = 0; c < size; c++)
                        {
                            if (c == 0 || modules[r, c] != last)
                            {
                                if (count >= 5) p += 3 + (count - 5);
                                last = modules[r, c];
                                count = 1;
                            }
                            else
                            {
                                count++;
                            }
                        }
                        if (count >= 5) p += 3 + (count - 5);
                    }
                    for (int c = 0; c < size; c++)
                    {
                        int count = 0;
                        bool last = false;
                        for (int r = 0; r < size; r++)
                        {
                            if (r == 0 || modules[r, c] != last)
                            {
                                if (count >= 5) p += 3 + (count - 5);
                                last = modules[r, c];
                                count = 1;
                            }
                            else
                            {
                                count++;
                            }
                        }
                        if (count >= 5) p += 3 + (count - 5);
                    }

                    // N2: 2x2 同色ブロック
                    for (int r = 0; r < size - 1; r++)
                    {
                        for (int c = 0; c < size - 1; c++)
                        {
                            bool colVal = modules[r, c];
                            if (colVal == modules[r, c + 1] && colVal == modules[r + 1, c] && colVal == modules[r + 1, c + 1])
                            {
                                p += 3;
                            }
                        }
                    }

                    // N4: 全体における黒白モジュールの比率
                    int total = size * size;
                    int dark = 0;
                    for (int r = 0; r < size; r++)
                    {
                        for (int c = 0; c < size; c++)
                        {
                            if (modules[r, c]) dark++;
                        }
                    }
                    int pct = Math.Abs(dark * 20 - total * 10) / total;
                    p += pct * 10;
                    return p;
                }

                int minPenalty = int.MaxValue;
                int bestMask = 0;
                for (int m = 0; m < 8; m++)
                {
                    ApplyMaskPattern(m);
                    DrawFormatBits(m);
                    int penalty = ComputePenalty();
                    if (penalty < minPenalty)
                    {
                        minPenalty = penalty;
                        bestMask = m;
                    }
                    ApplyMaskPattern(m); // 反転を戻す
                }

                ApplyMaskPattern(bestMask);
                DrawFormatBits(bestMask);

                return new PureQrEncoder(ver, level, modules, bestMask);
            }

            #region Math & Galois Field

            private static readonly byte[] EXP_TABLE = new byte[512];
            private static readonly byte[] LOG_TABLE = new byte[256];

            static PureQrEncoder()
            {
                int xVal = 1;
                for (int i = 0; i < 255; i++)
                {
                    EXP_TABLE[i] = (byte)xVal;
                    LOG_TABLE[xVal] = (byte)i;
                    xVal <<= 1;
                    if ((xVal & 0x100) != 0) xVal ^= 0x11D;
                }
                for (int i = 255; i < 512; i++)
                {
                    EXP_TABLE[i] = EXP_TABLE[i - 255];
                }
            }

            private static byte GfMul(int x, int y)
            {
                if (x == 0 || y == 0) return 0;
                return EXP_TABLE[LOG_TABLE[x] + LOG_TABLE[y]];
            }

            private static byte[] PolyMul(byte[] p1, byte[] p2)
            {
                byte[] coeff = new byte[p1.Length + p2.Length - 1];
                for (int i = 0; i < p1.Length; i++)
                {
                    for (int j = 0; j < p2.Length; j++)
                    {
                        coeff[i + j] ^= GfMul(p1[i], p2[j]);
                    }
                }
                return coeff;
            }

            private static byte[] PolyMod(byte[] divident, byte[] divisor)
            {
                var result = new List<byte>(divident);
                while (result.Count >= divisor.Length)
                {
                    byte coeff = result[0];
                    for (int i = 0; i < divisor.Length; i++)
                    {
                        result[i] ^= GfMul(divisor[i], coeff);
                    }
                    while (result.Count > 0 && result[0] == 0)
                    {
                        result.RemoveAt(0);
                    }
                }
                return result.ToArray();
            }

            private static byte[] GenerateEcPoly(int degree)
            {
                byte[] poly = { 1 };
                for (int i = 0; i < degree; i++)
                {
                    poly = PolyMul(poly, new byte[] { 1, EXP_TABLE[i] });
                }
                return poly;
            }

            private static byte[] RsEncode(byte[] data, int degree)
            {
                byte[] genPoly = GenerateEcPoly(degree);
                byte[] padded = new byte[data.Length + degree];
                Array.Copy(data, 0, padded, 0, data.Length);
                byte[] remainder = PolyMod(padded, genPoly);

                byte[] result = new byte[degree];
                int start = degree - remainder.Length;
                if (start >= 0)
                {
                    Array.Copy(remainder, 0, result, start, remainder.Length);
                }
                return result;
            }

            private static int GetBchDigit(int data)
            {
                int digit = 0;
                while (data != 0)
                {
                    digit++;
                    data >>= 1;
                }
                return digit;
            }

            private const int G15 = (1 << 10) | (1 << 8) | (1 << 5) | (1 << 4) | (1 << 2) | (1 << 1) | (1 << 0);
            private const int G15_MASK = (1 << 14) | (1 << 12) | (1 << 10) | (1 << 4) | (1 << 1);
            private static readonly int G15_BCH = GetBchDigit(G15);

            private static int GetFormatEncodedBits(int eclOrdinal, int mask)
            {
                int[] formatBits = { 1, 0, 3, 2 }; // L:1, M:0, Q:3, H:2
                int data = (formatBits[eclOrdinal] << 3) | mask;
                int d = data << 10;
                while (GetBchDigit(d) - G15_BCH >= 0)
                {
                    d ^= (G15 << (GetBchDigit(d) - G15_BCH));
                }
                return ((data << 10) | d) ^ G15_MASK;
            }

            private static int[] GetAlignmentCoords(int ver)
            {
                if (ver == 1) return new int[0];
                int posCount = (ver / 7) + 2;
                int size = ver * 4 + 17;
                int intervals = (size == 145) ? 26 : (int)Math.Ceiling((size - 13) / (2.0 * posCount - 2.0)) * 2;
                var positions = new List<int>(posCount) { size - 7 };
                for (int i = 1; i < posCount - 1; i++)
                {
                    positions.Add(positions[i - 1] - intervals);
                }
                positions.Add(6);
                positions.Reverse();
                return positions.ToArray();
            }

            #endregion

            #region Tables

            public static readonly int[] TOTAL_CODEWORDS_TABLE = {
                0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346, 404, 466, 532, 581, 655, 733, 815, 901, 991, 1085,
                1156, 1258, 1364, 1474, 1588, 1706, 1828, 1921, 2051, 2185, 2323, 2465, 2611, 2761, 2876, 3034, 3196, 3362, 3532, 3706
            };

            public static readonly int[] EC_CODEWORDS_TABLE = {
                7, 10, 13, 17,   10, 16, 22, 28,   15, 26, 36, 44,   20, 36, 52, 64,   26, 48, 72, 88,
                36, 64, 96, 112, 40, 72, 108, 130, 48, 88, 132, 156, 60, 110, 160, 192, 72, 130, 192, 224,
                80, 150, 224, 264, 96, 176, 260, 308, 104, 198, 288, 352, 120, 216, 320, 384, 132, 240, 360, 432,
                144, 280, 408, 480, 168, 308, 448, 532, 180, 338, 504, 588, 196, 364, 546, 650, 224, 416, 600, 700,
                224, 442, 644, 750, 252, 476, 690, 816, 270, 504, 750, 900, 300, 560, 810, 960, 312, 588, 870, 1050,
                336, 644, 952, 1110, 360, 700, 1020, 1200, 390, 728, 1050, 1260, 420, 784, 1140, 1350, 450, 812, 1200, 1440,
                480, 868, 1290, 1530, 510, 924, 1350, 1620, 540, 980, 1440, 1710, 570, 1036, 1530, 1800, 570, 1064, 1590, 1890,
                600, 1120, 1680, 1980, 630, 1204, 1770, 2100, 660, 1260, 1860, 2220, 720, 1316, 1950, 2310, 750, 1372, 2040, 2430
            };

            public static readonly int[] EC_BLOCKS_TABLE = {
                1, 1, 1, 1,   1, 1, 1, 1,   1, 1, 2, 2,   1, 2, 2, 4,   1, 2, 4, 4,
                2, 4, 4, 4,   2, 4, 6, 5,   2, 4, 6, 6,   2, 5, 8, 8,   4, 5, 8, 8,
                4, 5, 8, 11,  4, 8, 10, 11, 4, 9, 12, 16, 4, 9, 16, 16, 6, 10, 12, 18,
                6, 10, 17, 16, 6, 11, 16, 19, 6, 13, 18, 21, 7, 14, 21, 25, 8, 16, 20, 25,
                8, 17, 23, 25, 9, 17, 23, 34, 9, 18, 25, 30, 10, 20, 27, 32, 12, 21, 29, 35,
                12, 23, 34, 37, 12, 25, 34, 40, 13, 26, 35, 42, 14, 28, 38, 45, 15, 29, 40, 48,
                16, 31, 43, 51, 17, 33, 45, 54, 18, 35, 48, 57, 19, 37, 51, 60, 19, 38, 53, 63,
                20, 40, 56, 66, 21, 43, 59, 70, 22, 45, 62, 74, 24, 47, 65, 77, 25, 49, 68, 81
            };

            #endregion
        }

        #endregion
    }
}
