using System;
using System.Runtime.InteropServices;
using System.Text;

public static class PdfText {
    const string Lib = "pdfium";
    [DllImport(Lib)] static extern void FPDF_InitLibrary();
    [DllImport(Lib)] static extern void FPDF_DestroyLibrary();
    [DllImport(Lib)] static extern IntPtr FPDF_LoadMemDocument(IntPtr data, int length, IntPtr password);
    [DllImport(Lib)] static extern void FPDF_CloseDocument(IntPtr doc);
    [DllImport(Lib)] static extern int FPDF_GetPageCount(IntPtr doc);
    [DllImport(Lib)] static extern IntPtr FPDF_LoadPage(IntPtr doc, int index);
    [DllImport(Lib)] static extern void FPDF_ClosePage(IntPtr page);
    [DllImport(Lib)] static extern IntPtr FPDFText_LoadPage(IntPtr page);
    [DllImport(Lib)] static extern void FPDFText_ClosePage(IntPtr text);
    [DllImport(Lib)] static extern int FPDFText_CountChars(IntPtr text);
    [DllImport(Lib)] static extern uint FPDFText_GetUnicode(IntPtr text, int index);
    [DllImport(Lib)] static extern int FPDFText_GetCharOrigin(IntPtr text, int index, out double x, out double y);
    [DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern IntPtr LoadLibrary(string path);

    public static string[] Read(byte[] bytes) {
        GCHandle pin = GCHandle.Alloc(bytes, GCHandleType.Pinned);
        FPDF_InitLibrary();
        try {
            IntPtr doc = FPDF_LoadMemDocument(pin.AddrOfPinnedObject(), bytes.Length, IntPtr.Zero);
            if (doc == IntPtr.Zero) throw new FormatException("PDF를 열 수 없습니다. 암호 또는 파일 상태를 확인하세요.");
            try {
                string[] pages = new string[FPDF_GetPageCount(doc)];
                for (int i = 0; i < pages.Length; ++i) pages[i] = ReadPage(doc, i);
                return pages;
            } finally { FPDF_CloseDocument(doc); }
        } finally { FPDF_DestroyLibrary(); pin.Free(); }
    }
    static string ReadPage(IntPtr doc, int index) {
        IntPtr page = FPDF_LoadPage(doc, index);
        if (page == IntPtr.Zero) throw new FormatException("페이지를 열 수 없습니다: " + (index+1));
        try {
            IntPtr text = FPDFText_LoadPage(page);
            if (text == IntPtr.Zero) throw new FormatException("페이지 텍스트를 읽지 못했습니다.");
            try {
                int count = FPDFText_CountChars(text);
                if (count <= 0) return "";
                var result = new StringBuilder(count);
                double baseline = double.NaN;
                for (int i = 0; i < count; i++) {
                    uint code = FPDFText_GetUnicode(text, i);
                    if (code == 10 || code == 13) {
                        if (result.Length > 0 && result[result.Length-1] != '\n') result.Append('\n');
                        baseline = double.NaN;
                        continue;
                    }
                    if (code < 32 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) continue;
                    double x, y;
                    if (code != 32 && FPDFText_GetCharOrigin(text, i, out x, out y) != 0) {
                        if (!double.IsNaN(baseline) && Math.Abs(y-baseline) > 4) result.Append('\n');
                        baseline = y;
                    }
                    result.Append(char.ConvertFromUtf32((int)code));
                }
                return result.ToString();
            } finally { FPDFText_ClosePage(text); }
        } finally { FPDF_ClosePage(page); }
    }
}
