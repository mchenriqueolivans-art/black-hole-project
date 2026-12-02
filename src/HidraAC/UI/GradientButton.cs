using System.Drawing;
using System.Drawing.Drawing2D;

namespace HidraAC.UI;

/// <summary>Botao com gradiente roxo e cantos arredondados (sem cara de botao padrao do Windows).</summary>
internal sealed class GradientButton : Control
{
    private bool _hover, _down;

    public float Radius { get; set; } = 12;

    public GradientButton()
    {
        SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint
                 | ControlStyles.ResizeRedraw | ControlStyles.SupportsTransparentBackColor, true);
        SetStyle(ControlStyles.Selectable, true);
        Cursor = Cursors.Hand;
        ForeColor = Color.White;
        BackColor = Theme.Background;
    }

    protected override void OnPaint(PaintEventArgs e)
    {
        try
        {
            PaintButton(e.Graphics);
        }
        catch (Exception ex)
        {
            UiErrors.Report("GradientButton.OnPaint", ex);
        }
    }

    private void PaintButton(Graphics g)
    {
        Theme.HighQuality(g);
        g.Clear(Parent?.BackColor ?? Theme.Background);
        var r = new RectangleF(0.5f, 0.5f, Width - 1.5f, Height - 1.5f);
        using var path = Draw.RoundRect(r, Radius);
        Color a = Theme.Accent, b = Theme.Accent2;
        if (!Enabled) { a = Theme.WithAlpha(a, 110); b = Theme.WithAlpha(b, 110); }
        else if (_down) { a = Theme.AccentDeep; b = Theme.Accent; }
        else if (_hover) { a = ControlPaint.Light(a, 0.15f); b = ControlPaint.Light(b, 0.1f); }
        using (var brush = new LinearGradientBrush(r, a, b, LinearGradientMode.Horizontal)) g.FillPath(brush, path);
        using (var shine = new LinearGradientBrush(r, Theme.WithAlpha(Color.White, 36), Theme.WithAlpha(Color.White, 0), LinearGradientMode.Vertical))
            g.FillPath(shine, path);
        if (Focused && ShowFocusCues)
        {
            using var pen = new Pen(Theme.WithAlpha(Color.White, 120), 1.5f);
            g.DrawPath(pen, path);
        }
        Draw.Text(g, Text, Font, Enabled ? ForeColor : Theme.WithAlpha(ForeColor, 170), new RectangleF(0, 0, Width, Height),
            StringAlignment.Center, StringAlignment.Center);
    }

    protected override void OnMouseEnter(EventArgs e) { _hover = true; Invalidate(); base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { _hover = _down = false; Invalidate(); base.OnMouseLeave(e); }
    protected override void OnMouseDown(MouseEventArgs e) { _down = e.Button == MouseButtons.Left; Invalidate(); base.OnMouseDown(e); }
    protected override void OnMouseUp(MouseEventArgs e) { _down = false; Invalidate(); base.OnMouseUp(e); }
    protected override void OnEnabledChanged(EventArgs e) { Invalidate(); base.OnEnabledChanged(e); }
    protected override void OnTextChanged(EventArgs e) { Invalidate(); base.OnTextChanged(e); }
    protected override void OnGotFocus(EventArgs e) { Invalidate(); base.OnGotFocus(e); }
    protected override void OnLostFocus(EventArgs e) { Invalidate(); base.OnLostFocus(e); }

    protected override bool IsInputKey(Keys keyData) => keyData is Keys.Enter or Keys.Space || base.IsInputKey(keyData);

    protected override void OnKeyDown(KeyEventArgs e)
    {
        if (e.KeyCode is Keys.Enter or Keys.Space) OnClick(EventArgs.Empty);
        base.OnKeyDown(e);
    }
}
