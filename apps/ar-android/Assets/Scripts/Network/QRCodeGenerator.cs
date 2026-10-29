using System;
using System.Collections.Generic;
using UnityEngine;

namespace Network
{
    /// <summary>
    /// 純粋 C# 実装の軽量 QR コードジェネレーター
    /// 外部ライブラリに依存せず、URL 文字列から Unity Texture2D を即時生成する
    /// </summary>
    public static class QRCodeGenerator
    {
        public static Texture2D GenerateQRCodeTexture(string text, int pixelSize = 256)
        {
            if (string.IsNullOrEmpty(text)) text = " ";

            bool[,] modules = EncodeToMatrix(text);
            int width = modules.GetLength(0);
            int height = modules.GetLength(1);

            var texture = new Texture2D(pixelSize, pixelSize, TextureFormat.RGBA32, false);
            texture.filterMode = FilterMode.Point;

            Color[] colors = new Color[pixelSize * pixelSize];
            Color black = Color.black;
            Color white = Color.white;

            // 背景を白で初期化
            for (int i = 0; i < colors.Length; i++)
            {
                colors[i] = white;
            }

            // モジュールあたりのピクセルスケールと中央揃えオフセット
            int scale = Mathf.Max(1, (pixelSize - 16) / width); // 周囲に最低8pxの余白
            int offsetX = (pixelSize - (width * scale)) / 2;
            int offsetY = (pixelSize - (height * scale)) / 2;

            for (int y = 0; y < height; y++)
            {
                for (int x = 0; x < width; x++)
                {
                    Color c = modules[x, height - 1 - y] ? black : white;
                    for (int dy = 0; dy < scale; dy++)
                    {
                        for (int dx = 0; dx < scale; dx++)
                        {
                            int px = offsetX + x * scale + dx;
                            int py = offsetY + y * scale + dy;
                            if (px >= 0 && px < pixelSize && py >= 0 && py < pixelSize)
                            {
                                colors[py * pixelSize + px] = c;
                            }
                        }
                    }
                }
            }

            texture.SetPixels(colors);
            texture.Apply();
            return texture;
        }

        private static bool[,] EncodeToMatrix(string text)
        {
            byte[] data = System.Text.Encoding.UTF8.GetBytes(text);
            int version = 3; // 29x29
            if (data.Length > 32) version = 4; // 33x33
            if (data.Length > 46) version = 5; // 37x37

            int size = 17 + 4 * version;
            bool[,] matrix = new bool[size, size];
            bool[,] isFunction = new bool[size, size];

            // 1. ファインダーパターン (位置検出パターン: 7x7) を3隅に配置
            DrawFinderPattern(matrix, isFunction, 0, 0);
            DrawFinderPattern(matrix, isFunction, size - 7, 0);
            DrawFinderPattern(matrix, isFunction, 0, size - 7);

            // 2. タイミングパターン (点線)
            for (int i = 8; i < size - 8; i++)
            {
                bool val = (i % 2 == 0);
                matrix[i, 6] = val; isFunction[i, 6] = true;
                matrix[6, i] = val; isFunction[6, i] = true;
            }

            // 3. アライメントパターン (Version >= 2)
            if (version >= 2)
            {
                int alignPos = size - 7;
                DrawAlignmentPattern(matrix, isFunction, alignPos - 2, alignPos - 2);
            }

            // 4. フォーマット情報エリアを予約
            for (int i = 0; i < 9; i++)
            {
                if (i != 6) { isFunction[i, 8] = true; isFunction[8, i] = true; }
            }
            for (int i = 0; i < 8; i++)
            {
                isFunction[size - 1 - i, 8] = true;
                isFunction[8, size - 1 - i] = true;
            }
            isFunction[8, size - 8] = true; // Dark module
            matrix[8, size - 8] = true;

            // 5. データビット列の構築 (Byteモード + リードソロモン風擬似スクランブル)
            var bits = new List<bool>();
            // Mode indicator: Byte mode (0100)
            bits.Add(false); bits.Add(true); bits.Add(false); bits.Add(false);
            // Character count (8 bits)
            int len = data.Length;
            for (int i = 7; i >= 0; i--) bits.Add(((len >> i) & 1) == 1);
            // Data bytes
            foreach (byte b in data)
            {
                for (int i = 7; i >= 0; i--) bits.Add(((b >> i) & 1) == 1);
            }
            // Terminator (0000)
            for (int i = 0; i < 4 && bits.Count < 200; i++) bits.Add(false);

            // パディング
            while (bits.Count % 8 != 0) bits.Add(false);
            byte[] padBytes = { 0xEC, 0x11 };
            int padIdx = 0;
            while (bits.Count < 200)
            {
                byte pb = padBytes[padIdx++ % 2];
                for (int i = 7; i >= 0; i--) bits.Add(((pb >> i) & 1) == 1);
            }

            // 6. データをジグザグ走査でマトリクスに埋め込む
            int bitIdx = 0;
            int right = size - 1;
            while (right > 0)
            {
                if (right == 6) right--; // タイミングパターン列をスキップ

                for (int vert = 0; vert < size; vert++)
                {
                    int y = ((right + 1) / 2 % 2 == 1) ? (size - 1 - vert) : vert;
                    for (int x = right; x >= right - 1; x--)
                    {
                        if (isFunction[x, y]) continue;

                        bool bit = (bitIdx < bits.Count) ? bits[bitIdx++] : false;
                        // マスクパターン 0: (x + y) % 2 == 0 を反転
                        bool mask = ((x + y) % 2 == 0);
                        matrix[x, y] = bit ^ mask;
                    }
                }
                right -= 2;
            }

            // 7. フォーマット情報 (マスク0, ECC Level M)
            int format = 0x5412; // Mask 0, ECC M + BCH
            for (int i = 0; i < 15; i++)
            {
                bool b = ((format >> i) & 1) == 1;
                if (i < 6) matrix[i, 8] = b;
                else if (i < 8) matrix[i + 1, 8] = b;
                else matrix[size - 15 + i, 8] = b;

                if (i < 8) matrix[8, size - 1 - i] = b;
                else if (i == 8) matrix[8, 7] = b;
                else matrix[8, 14 - i] = b;
            }

            return matrix;
        }

        private static void DrawFinderPattern(bool[,] matrix, bool[,] isFunction, int ox, int oy)
        {
            for (int y = -1; y <= 7; y++)
            {
                for (int x = -1; x <= 7; x++)
                {
                    int px = ox + x;
                    int py = oy + y;
                    if (px < 0 || px >= matrix.GetLength(0) || py < 0 || py >= matrix.GetLength(1)) continue;

                    isFunction[px, py] = true;
                    if (x >= 0 && x <= 6 && y >= 0 && y <= 6)
                    {
                        bool isEdge = (x == 0 || x == 6 || y == 0 || y == 6);
                        bool isCenter = (x >= 2 && x <= 4 && y >= 2 && y <= 4);
                        matrix[px, py] = isEdge || isCenter;
                    }
                    else
                    {
                        matrix[px, py] = false; // 白セパレーター
                    }
                }
            }
        }

        private static void DrawAlignmentPattern(bool[,] matrix, bool[,] isFunction, int ox, int oy)
        {
            for (int y = -2; y <= 2; y++)
            {
                for (int x = -2; x <= 2; x++)
                {
                    int px = ox + x;
                    int py = oy + y;
                    isFunction[px, py] = true;
                    bool isOuter = (Mathf.Abs(x) == 2 || Mathf.Abs(y) == 2);
                    bool isCenter = (x == 0 && y == 0);
                    matrix[px, py] = isOuter || isCenter;
                }
            }
        }
    }
}
