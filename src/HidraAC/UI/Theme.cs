using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;

namespace HidraAC.UI;

internal static class Theme
{
    public static readonly Color Background = ColorTranslator.FromHtml("#07060B");
    public static readonly Color Panel = ColorTranslator.FromHtml("#120E1C");
    public static readonly Color PanelBorder = ColorTranslator.FromHtml("#2A2140");
    public static readonly Color Accent = ColorTranslator.FromHtml("#8B5CF6");
    public static readonly Color AccentHover = ColorTranslator.FromHtml("#A78BFA");
    public static readonly Color Text = ColorTranslator.FromHtml("#EDE9FE");
    public static readonly Color Muted = ColorTranslator.FromHtml("#A59DBF");
    public static readonly Color Danger = ColorTranslator.FromHtml("#F43F5E");
    public static readonly Color Ok = ColorTranslator.FromHtml("#22C55E");
    public static readonly Color Warn = ColorTranslator.FromHtml("#F59E0B");
    public static readonly Color Gray = ColorTranslator.FromHtml("#9CA3AF");

    public const string FontName = "Segoe UI";

    public static Font Font(float size, FontStyle style = FontStyle.Regular) => new(FontName, size, style, GraphicsUnit.Point);

    /// <summary>Icone gerado em codigo: circulo roxo com um "H" branco.</summary>
    public static Icon AppIcon(int size = 32)
    {
        using var bmp = new Bitmap(size, size);
        using (var g = Graphics.FromImage(bmp))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
            g.Clear(Color.Transparent);
            using var brush = new SolidBrush(Accent);
            g.FillEllipse(brush, 1, 1, size - 2, size - 2);
            using var font = new Font(FontName, size * 0.5f, FontStyle.Bold, GraphicsUnit.Pixel);
            var fmt = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center };
            g.DrawString("H", font, Brushes.White, new RectangleF(0, 1, size, size), fmt);
        }
        return Icon.FromHandle(bmp.GetHicon());
    }

    public static Button PrimaryButton(string text)
    {
        var b = new Button
        {
            Text = text,
            FlatStyle = FlatStyle.Flat,
            BackColor = Accent,
            ForeColor = Color.White,
            Font = Font(11f, FontStyle.Bold),
            Cursor = Cursors.Hand,
            UseVisualStyleBackColor = false,
        };
        b.FlatAppearance.BorderSize = 0;
        b.FlatAppearance.MouseOverBackColor = AccentHover;
        b.FlatAppearance.MouseDownBackColor = AccentHover;
        return b;
    }

    public static Button GhostButton(string text, Color border)
    {
        var b = new Button
        {
            Text = text,
            FlatStyle = FlatStyle.Flat,
            BackColor = Background,
            ForeColor = Text,
            Font = Font(9.5f),
            Cursor = Cursors.Hand,
            UseVisualStyleBackColor = false,
        };
        b.FlatAppearance.BorderColor = border;
        b.FlatAppearance.BorderSize = 1;
        b.FlatAppearance.MouseOverBackColor = Panel;
        b.FlatAppearance.MouseDownBackColor = Panel;
        return b;
    }

    public static Label Label(string text, float size, Color color, FontStyle style = FontStyle.Regular)
        => new()
        {
            Text = text,
            Font = Font(size, style),
            ForeColor = color,
            BackColor = Color.Transparent,
            AutoSize = false,
        };
}

/// <summary>Painel escuro com borda fina.</summary>
internal sealed class Card : Panel
{
    public Card()
    {
        BackColor = Theme.Panel;
        DoubleBuffered = true;
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        using var pen = new Pen(Theme.PanelBorder);
        e.Graphics.DrawRectangle(pen, 0, 0, Width - 1, Height - 1);
    }
}
