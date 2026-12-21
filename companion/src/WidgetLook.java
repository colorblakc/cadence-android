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
        float em = size == SMALL ? (hours ? 3.55f : 2.35f) : (hours ? 3.3f : 2.15f);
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

    public static final int ANCHOR_RIGHT = 0, ANCHOR_LEFT = 1, ANCHOR_BOTTOM = 2, ANCHOR_TOP = 3;

    /** Expressive emote pose for the current widget state, or "" when paused/unpaired so quiet stays uncluttered. */
    public static String pose(String key, boolean quiet, boolean hours, boolean running) {
        if (quiet) return "";
        switch (key) {
            case "call": return hours ? "booth_worried" : "side";
            case "fin": return "tilt";
            case "next": return hours ? "booth_thought" : "top";
            case "idle": return hours ? "booth_heart" : "bottom";
            case "off": return "booth_heart";
            case "rest": return "corner";
            case "lost": return running ? "booth_thought" : "booth_question";
            default: return "corner";
        }
    }

    /** Edge anchor used to keep cut-off poses flush against a card boundary or resting cleanly on top/bottom. */
    public static int emoteAnchor(String pose) {
        switch (pose) {
            case "corner": case "booth_surprised": return ANCHOR_LEFT;
            case "bottom": case "booth_heart": return ANCHOR_BOTTOM;
            case "top": case "booth_thought": return ANCHOR_TOP;
            default: return ANCHOR_RIGHT;
        }
    }

    /** Opaque silhouette bounds {left, top, right, bottom} in [0,1] for widget_vadu_* (jaanu) or widget_jaanu_* (vadu). */
    public static float[] emoteBounds(String pose, boolean jaanu) {
        if (jaanu) {
            switch (pose) {
                case "side": return new float[]{0.24f, 0.00f, 1.00f, 1.00f};
                case "tilt": case "booth_soft": return new float[]{0.19f, 0.07f, 1.00f, 1.00f};
                case "corner": return new float[]{0.00f, 0.07f, 0.81f, 1.00f};
                case "booth_surprised": return new float[]{0.00f, 0.07f, 0.90f, 1.00f};
                case "bottom": return new float[]{0.00f, 0.29f, 0.94f, 1.00f};
                case "booth_heart": return new float[]{0.09f, 0.38f, 0.86f, 1.00f};
                case "top": return new float[]{0.06f, 0.00f, 1.00f, 0.71f};
                case "booth_thought": return new float[]{0.06f, 0.00f, 1.00f, 0.78f};
                case "booth_question": return new float[]{0.17f, 0.00f, 1.00f, 0.98f};
                case "booth_worried": return new float[]{0.11f, 0.00f, 1.00f, 1.00f};
                default: return new float[]{0.10f, 0.10f, 0.90f, 0.90f};
            }
        }
        switch (pose) {
            case "side": return new float[]{0.36f, 0.12f, 1.00f, 1.00f};
            case "tilt": case "booth_soft": return new float[]{0.28f, 0.24f, 1.00f, 1.00f};
            case "corner": case "booth_surprised": return new float[]{0.00f, 0.24f, 0.72f, 1.00f};
            case "bottom": return new float[]{0.08f, 0.45f, 0.93f, 1.00f};
            case "booth_heart": return new float[]{0.16f, 0.45f, 0.85f, 1.00f};
            case "top": return new float[]{0.07f, 0.00f, 0.92f, 0.55f};
            case "booth_thought": return new float[]{0.07f, 0.00f, 0.92f, 0.63f};
            case "booth_question": return new float[]{0.36f, 0.12f, 1.00f, 1.00f};
            case "booth_worried": return new float[]{0.20f, 0.18f, 1.00f, 1.00f};
            default: return new float[]{0.10f, 0.10f, 0.90f, 0.90f};
        }
    }

    /** Widest wrapped line of static hero text in dp, matching wrapLines' advance width. */
    public static float maxLineWidth(String text, float sp, float width) {
        text = nobreak(text);
        float best = 0, used = 0, space = textWidth(" ", sp, -.04f) * 1.03f;
        for (String word : text.split(" ")) {
            float len = textWidth(word, sp, -.04f) * 1.03f;
            if (used > 0 && used + space + len > width) { best = Math.max(best, used); used = len; }
            else used += (used > 0 ? space : 0) + len;
        }
        return Math.min(width, Math.max(best, used));
    }

    /** Depth-effect geometry inside the hero frame (in dp):
     *  {emoteSize, emoteX, textPadLeft, textPadTop, textPadBottom, emoteAlpha}. */
    public static float[] emoteLayout(String pose, boolean jaanu, int size, int w, float frameH,
                                      float textW, float textDp, int lines, boolean running, float topPad) {
        if (pose == null || pose.isEmpty() || frameH <= 0) return new float[]{0, 0, 0, topPad, 0, 0};
        float heroW = Math.max(1f, w - 2f);
        float padStart = size == SMALL ? 16 : size == MEDIUM ? 18 : 20;
        float availW = textWidth(size, w);
        float[] b = emoteBounds(pose, jaanu);
        float contentH = Math.max(0.45f, b[3] - b[1]);
        boolean dense = !running && lines >= 2;
        float targetVisH = size == SMALL
            ? frameH * (running ? 0.60f : dense ? 0.42f : 0.52f)
            : Math.min(frameH * (dense ? 0.55f : 0.94f), w * 0.34f);
        float maxS = Math.min(frameH, size == SMALL ? Math.min(frameH * 0.78f, w * 0.34f) : Math.min(frameH, w * 0.40f));
        if (dense) maxS = Math.min(maxS, size == SMALL ? 30f : 52f);
        float emoteS = Math.max(Math.min(frameH, 22f), Math.min(maxS, targetVisH / contentH));
        float alpha = dense ? 175f : 255f;

        int anc = emoteAnchor(pose);
        float overlap = dense ? 0f : running
            ? (size == SMALL ? Math.min(textDp * 0.16f, 6f) : Math.min(textDp * 0.24f, 14f))
            : (size == SMALL ? 2f : Math.min(textDp * 0.14f, 7f));
        float textH = Math.min(frameH, lines * textDp * LINE);
        float vRoom = Math.max(0f, frameH - textH);
        float maxShiftX = Math.max(0f, availW - textW);
        float padLeft = 0f, padTop = topPad, padBot = 0f, emoteX = 0f;

        if (anc == ANCHOR_RIGHT) {
            emoteX = heroW - emoteS;
            float headLeft = 1f + emoteX + b[0] * emoteS;
            if (size != SMALL && textW < availW - 10f && !dense) {
                padLeft = Math.max(0f, Math.min(maxShiftX, headLeft + overlap - padStart - textW));
            } else if (size == SMALL && topPad == 0f) {
                padBot = 2f * Math.min(3.5f, vRoom * 0.35f);
            }
        } else if (anc == ANCHOR_LEFT) {
            emoteX = 0f;
            float headRight = 1f + b[2] * emoteS;
            if (textW < availW - 8f && !dense) {
                padLeft = Math.max(0f, Math.min(maxShiftX, headRight - overlap - padStart));
            }
            if (topPad == 0f) padBot = 2f * Math.min(size == SMALL ? 4f : 5f, vRoom * 0.35f);
        } else if (anc == ANCHOR_BOTTOM) {
            if (size != SMALL && textW < availW - 30f && !dense) padLeft = (availW - textW) * 0.30f;
            float textEnd = padStart + padLeft + textW;
            float headStart = textEnd - overlap - (size == SMALL ? 0.08f : 0.16f) * emoteS;
            emoteX = Math.max(0f, Math.min(heroW - emoteS, headStart - 1f - b[0] * emoteS));
            float delta = 2f * Math.min(size == SMALL ? 7f : 9f, vRoom * 0.45f);
            float take = Math.min(topPad, delta);
            padTop = topPad - take;
            padBot = delta - take;
        } else {
            if (size != SMALL && textW < availW - 30f && !dense) padLeft = (availW - textW) * 0.30f;
            float textEnd = padStart + padLeft + textW;
            float headStart = textEnd - overlap - (size == SMALL ? 0.08f : 0.16f) * emoteS;
            emoteX = Math.max(0f, Math.min(heroW - emoteS, headStart - 1f - b[0] * emoteS));
            if (topPad == 0f) padTop = 2f * Math.min(size == SMALL ? 7f : 9f, vRoom * 0.45f);
        }
        return new float[]{emoteS, emoteX, padLeft, padTop, padBot, alpha};
    }
}
