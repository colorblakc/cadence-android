package app.cadence.partner;

/** The widgets' colours and short wording, kept free of Android so test-java.sh can check them. */
public final class WidgetLook {
    public static final int SMALL = 0, MEDIUM = 1, LARGE = 2;

    private static int rgb(int r, int g, int b) { return 0xff000000 | r << 16 | g << 8 | b; }

    /** The colour while Vadu is free follows the Appearance setting; the spec's table has the same values. */
    static int free(String theme) {
        switch (theme) {
            case "aurora": return rgb(201, 139, 255);
            case "ember": return rgb(255, 138, 128);
            case "lagoon": return rgb(45, 212, 191);
            case "rainbow": return rgb(255, 160, 150);
            case "dreams": return rgb(155, 200, 255);
            case "lavender": return rgb(244, 143, 197);
            case "cucumber": return rgb(160, 214, 110);
            default: return rgb(110, 168, 255);
        }
    }
    public static int glow(String key, String theme) {
        switch (key) {
            case "call": return rgb(255, 150, 64);
            case "fin": return rgb(245, 211, 63);
            case "off": case "rest": return rgb(180, 156, 255);
            case "lost": return rgb(140, 150, 168);
            default: return free(theme);
        }
    }
    /** Label text: 45% glow and 55% white. */
    public static int tint(int glow) {
        int out = 0xff000000;
        for (int shift = 16; shift >= 0; shift -= 8)
            out |= Math.round(.45f * (glow >> shift & 255) + .55f * 255) << shift;
        return out;
    }

    // Size maths. Android's Paint isn't available to the tests, so text widths come from an advance table
    // (em, Roboto Light, slightly generous). Measured: 10:59:59 at 28dp is 92dp, 59:59 at 40dp is 85dp.
    static final float LINE = 1.172f;
    private static final float DIGIT = .50f, COLON = .15f;

    public static float clockWidth(String clock, float sp) {
        float em = 0;
        for (char c : clock.toCharArray()) em += c == ':' ? COLON : DIGIT;
        return em * sp;
    }
    /** Width of ordinary text in dp; spacing is the letter spacing in em. */
    public static float textWidth(String text, float sp, float spacing) {
        float em = 0;
        for (char c : text.toCharArray()) {
            if (c == ' ' || c == '\u00a0') em += .25f;
            else if (c == '–') em += .78f;
            else if ("iljtfI.,'’:;!|".indexOf(c) >= 0) em += .27f;
            else if ("mwMW".indexOf(c) >= 0) em += .85f;
            else if (Character.isDigit(c)) em += .56f;
            else if (Character.isUpperCase(c)) em += .63f;
            else em += .54f;
            em += spacing;
        }
        return em * sp;
    }

    /** Room for text inside a widget of w x h dp, and what the clock or word frame has left in height. */
    public static float textWidth(int size, int w) { return w - (size == SMALL ? 28 : size == MEDIUM ? 36 : 40); }
    public static float frameHeight(int size, int h, int whenLines, boolean night, boolean facts) {
        if (size == SMALL) return h - 28 - 17 - whenLines * 16;
        if (size == MEDIUM) return h - 28 - 17 - (night ? 22 : 0);
        return h - 34 - 19 - whenLines * 18 - (night ? 68 : 0) - (facts ? 75 : 0);
    }
    /** Lines the "when" text takes (the medium widget has it on the top row). */
    public static int whenLines(String when, int size, int w) {
        if (size == MEDIUM) return 0;
        float sp = size == SMALL ? 13 : 15;
        return textWidth(when, sp, 0) <= textWidth(size, w) ? 1 : 2;
    }
    /** A clock of an hour or more (counted a few minutes early, as the widget only refreshes now and then). */
    public static boolean hours(long ms) { return Math.abs(ms) >= 55 * 60000L; }

    /** Largest clock size that fits the width and the frame, up to the design size. */
    public static float clockDp(int size, boolean hours, int w, int h, int whenLines, boolean night, boolean facts) {
        float design = size == SMALL ? 47 : size == MEDIUM ? 60 : 76;
        float em = hours ? 3.3f : 2.15f;
        float fit = Math.min(design, Math.min(textWidth(size, w) / em, frameHeight(size, h, whenLines, night, facts) / LINE));
        return Math.max(12, (float) Math.floor(fit * 2) / 2);
    }

    /** Lines the text takes at this size, wrapping between words; MAX_VALUE if a single word is wider than the room. */
    public static int wrapLines(String text, float sp, float width) {
        int lines = 1;
        float used = 0, space = textWidth(" ", sp, -.04f) * 1.03f;
        for (String word : text.split(" ")) {
            float len = textWidth(word, sp, -.04f) * 1.03f; // the table runs slightly low for some long words
            if (len > width) return Integer.MAX_VALUE;
            if (used > 0 && used + space + len > width) { lines++; used = len; } else used += (used > 0 ? space : 0) + len;
        }
        return lines;
    }
    /** Largest word size, at most three lines and never splitting a word; the floor of 12 ends in an ellipsis. */
    public static float wordDp(String text, int size, int w, int h, int whenLines, boolean night, boolean facts, boolean roomy) {
        text = nobreak(text);
        float max = size == SMALL ? 32 : size == MEDIUM ? 42 : roomy ? 64 : 56;
        float frame = frameHeight(size, h, whenLines, night, facts), width = textWidth(size, w);
        for (float sp = max; sp > 12; sp--) {
            int lines = wrapLines(text, sp, width);
            if (lines <= 3 && lines * sp * LINE <= frame) return sp;
        }
        return 12;
    }
    /** A time keeps "10:30" and "PM" together so it wraps as one word or shrinks. */
    public static String nobreak(String text) { return text.replaceAll("(\\d:\\d\\d) ([AP]M)", "$1\u00a0$2"); }
    /** Top padding that sits a word of `lines` lines at the bottom of its frame; 0 unless the layout is roomy. */
    public static float topPad(float frame, int lines, float sp, boolean roomy) {
        return roomy ? Math.max(0, frame - lines * sp * LINE - 5) : 0;
    }
    /** Medium widget's top row: label (14) and when (13.5) shrink together until both fit, down to 9. */
    public static float[] topRow(String label, String when, float width) {
        float need = textWidth(label, 14, 0) + textWidth(when, 13.5f, 0);
        float k = Math.min(1, width * .98f / need);
        return new float[]{Math.max(9, 14 * k), Math.max(9, 13.5f * k)};
    }
    /** One line of text at the largest size up to max that fits the width. */
    public static float fitDp(String text, float width, float max, float min) {
        float sp = max;
        while (sp > min && textWidth(text, sp, 0) > width) sp -= .5f;
        return sp;
    }

    public static String shorten(String label, String key, int size) {
        if (size == LARGE) return label;
        if (size == SMALL) label = label.replace("Vadu is on a call", "Vadu on a call");
        if (key.equals("fin")) return size == SMALL ? "Minutes left" : label.replace("Stream ended, finishing in", "Finishing in");
        return size == SMALL ? label.replace("Vadu has been free for", "Vadu is free") : label;
    }
    public static String shortWhen(String when, String key) {
        if (key.equals("fin") && when.contains(" to ")) when = "By " + when.substring(when.indexOf(" to ") + 4);
        if (key.equals("rest")) when = when.replaceAll(",.*", "");
        return when.replace(" IST", "").replaceAll(", \\d+:\\d\\d [AP]M$", "").replace("Last update ", "");
    }
}
