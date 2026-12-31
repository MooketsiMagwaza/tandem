// Hardware and type for the server cut. Run from video/ with headless.sh.
// Each surface is drawn in its own local coordinate system, then projected
// with the same orthographic camera. Distances are in design pixels.
#include <algorithm>
#include <cairo-ft.h>
#include <cairo.h>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <initializer_list>
#include <jpeglib.h>
#include <string>
#include <vector>
using namespace std;
using Color = unsigned;
constexpr Color ink = 0x0d0c0b, bone = 0xf5efe7, orange = 0xff4b2b, lime = 0xc9f03a, blue = 0x2f4bff,
                pink = 0xff9fc8;
constexpr double pi = M_PI;
cairo_t *g;
cairo_font_face_t *inter, *mono;
double beat;
double sat(double x) { return clamp(x, 0., 1.); }
double ease(double a, double b) {
    double t = sat((beat - a) / (b - a));
    return t * t * t * (10 + t * (-15 + 6 * t));
}
double out(double a, double d) { return 1 - pow(1 - sat((beat - a) / d), 4); }
void save() { cairo_save(g); }
void pop() { cairo_restore(g); }
void move(double x, double y) { cairo_translate(g, x, y); }
void scale(double s) { cairo_scale(g, s, s); }
void color(Color c, double a = 1) {
    cairo_set_source_rgba(g, (c >> 16) / 255., (c >> 8 & 255) / 255., (c & 255) / 255., a);
}
void stop(cairo_pattern_t *p, double t, Color c, double a = 1) {
    cairo_pattern_add_color_stop_rgba(p, t, (c >> 16) / 255., (c >> 8 & 255) / 255., (c & 255) / 255., a);
}
void use(cairo_pattern_t *p) {
    cairo_set_source(g, p);
    cairo_pattern_destroy(p);
}
void gradient(double x, double y, double w, double h, initializer_list<Color> cs) {
    auto *p = cairo_pattern_create_linear(x, y, x + w, y + h);
    int i = 0;
    for (auto c : cs)
        stop(p, double(i++) / (cs.size() - 1), c);
    use(p);
}
void rect(double x, double y, double w, double h, double r = 0) {
    if (r == 0) {
        cairo_rectangle(g, x, y, w, h);
        return;
    }
    cairo_new_sub_path(g);
    cairo_arc(g, x + w - r, y + r, r, -pi / 2, 0);
    cairo_arc(g, x + w - r, y + h - r, r, 0, pi / 2);
    cairo_arc(g, x + r, y + h - r, r, pi / 2, pi);
    cairo_arc(g, x + r, y + r, r, pi, 1.5 * pi);
    cairo_close_path(g);
}
void box(double x, double y, double w, double h, double r, Color c, double alpha = 1) {
    rect(x, y, w, h, r);
    color(c, alpha);
    cairo_fill(g);
}
void dot(double x, double y, double r, Color c, double a = 1) {
    color(c, a);
    cairo_arc(g, x, y, r, 0, 2 * pi);
    cairo_fill(g);
}
void glow(double x, double y, double r, Color c, double alpha) {
    auto *p = cairo_pattern_create_radial(x, y, 0, x, y, r);
    stop(p, 0, c, alpha);
    stop(p, .45, c, alpha * .36);
    stop(p, 1, c, 0);
    use(p);
    rect(x - r, y - r, 2 * r, 2 * r);
    cairo_fill(g);
}
void led(double x, double y, Color c, double r = 3) {
    dot(x, y, r + 2, 0);
    glow(x, y, 7 * r, c, .48);
    dot(x, y, r, c);
    dot(x, y, r * .54, 0xffffff, .78);
}
void label(string s, double x, double y, double size, Color c, bool center = false, bool code = false,
           double track = -.05) {
    cairo_set_font_face(g, code ? mono : inter);
    cairo_set_font_size(g, size);
    auto *opts = cairo_font_options_create();
    cairo_font_options_set_hint_metrics(opts, CAIRO_HINT_METRICS_OFF);
    cairo_font_options_set_hint_style(opts, CAIRO_HINT_STYLE_NONE);
    cairo_font_options_set_variations(opts, code ? "wght=500" : "wght=630");
    cairo_set_font_options(g, opts);
    cairo_font_options_destroy(opts);
    color(c);
    cairo_text_extents_t e;
    double step = code ? 0 : track * size;
    if (center) {
        cairo_text_extents(g, s.c_str(), &e);
        x -= (e.x_advance + step * (s.size() - 1)) / 2;
    }
    for (char ch : s) {
        char t[] = {ch, 0};
        cairo_move_to(g, x, y);
        cairo_show_text(g, t);
        cairo_text_extents(g, t, &e);
        x += e.x_advance + step;
    }
}
void words(double start, double end, Color c, string a, string b) {
    int i = 0;
    for (auto line : {a, b}) {
        double y = 208 + 113 * i;
        save();
        rect(0, y, 1080, 127);
        cairo_clip(g);
        label(line, 72,
              y + 94 + 136 * (1 - out(start + .28 * i, 1.7) - ease(end - .82 + .1 * i, end + .1 * i)), 106,
              c);
        pop();
        i++;
    }
}
void field(Color c, Color d) {
    color(c);
    cairo_paint(g);
    for (int i = 0; i < 40; i++)
        for (int j = 0; j < 72; j++) {
            cairo_new_sub_path(g);
            cairo_arc(g, i * 27 + 13, j * 27 + 13, 4, 0, pi * 2);
        }
    color(d, .10);
    cairo_fill(g);
}
void shadow(double x, double y, double w, double h, double a) {
    save();
    move(x, y);
    cairo_scale(g, w, h);
    glow(0, 0, 1, 0, a);
    pop();
}
void transform(double a, double b, double c, double d, double x, double y) {
    cairo_matrix_t mat = {a, b, c, d, x, y};
    cairo_transform(g, &mat);
}
// Rounded aluminium enclosure, with a continuous reflection around the machined corners.
void mini(double x, double y, double s, double az, double el) {
    save();
    move(x, y);
    scale(s);
    double a = cos(az), b = sin(az), e = sin(el), h = 180 * cos(el);
    shadow(0, 290, 550, 172, .48);
    save();
    transform(a, b * e, -b, a * e, 0, h / 2 + 26);
    dot(0, 0, 295, 0x111110);
    pop();
    auto lid = [&](double v) {
        save();
        transform(a, b * e, -b, a * e, 0, v);
        rect(-340, -340, 680, 680, 90);
        pop();
    };
    double w = 250 * (a + abs(b)) + 90;
    lid(h / 2);
    gradient(-w, 0, w * 2, 0, {0x333537, 0x777878, 0xb5b5b5, 0x333535});
    cairo_fill(g);
    for (double v = h / 2 - 4; v > -h / 2; v -= 3)
        lid(v);
    gradient(-w, 0, 2 * w, 0,
             {0x606265, 0xa2a3a4, 0x999b9e, 0xcaccce, 0xe7e7e8, 0x9a9c9f, 0x8f9092, 0x444548});
    cairo_set_fill_rule(g, CAIRO_FILL_RULE_WINDING);
    cairo_fill(g);
    save();
    transform(a, b * e, 0, cos(el), -340 * b, 340 * a * e);
    for (int x : {-238, -164}) {
        box(x, -9, 43, 18, 9, 0xd7d6d6);
        box(x, -10, 43, 17, 8, 0x141414);
        box(x + 6, -4, 31, 4, 2, 0x5a5a59);
    }
    dot(-83, 0, 15, 0x626364);
    dot(-83, 0, 13, 0x111111);
    dot(-83, 0, 10, 0);
    led(240, 0, 0xfafaff, 3.6);
    pop();
    save();
    transform(a, b * e, -b, a * e, 0, -h / 2);
    rect(-340, -340, 680, 680, 90);
    gradient(-320, 260, 630, -540, {0xa7a9ae, 0xe8e9ea, 0xd0d2d5, 0xf5f6f8});
    cairo_fill_preserve(g);
    color(0xffffff, .8);
    cairo_set_line_width(g, 3);
    cairo_stroke(g);
    // Inlaid mark.
    cairo_move_to(g, 0, -51);
    cairo_curve_to(g, -85, -94, -107, -4, -61, 68);
    cairo_curve_to(g, -30, 118, -31, 80, 7, 84);
    cairo_curve_to(g, 38, 85, 51, 113, 80, 34);
    cairo_curve_to(g, 49, 20, 45, -16, 73, -37);
    cairo_curve_to(g, 51, -68, 30, -63, 0, -51);
    cairo_close_path(g);
    cairo_move_to(g, 0, -61);
    cairo_curve_to(g, -2, -86, 20, -108, 43, -109);
    cairo_curve_to(g, 44, -83, 23, -60, 0, -61);
    gradient(-30, -75, 52, 155, {0x0b0c0e, 0x333537, 0x101113});
    cairo_fill(g);
    pop();
    pop();
}
// Front panels are repeated along the rack. Indicator lights have independent phases.
void panel(int k) {
    box(0, 0, 600, 85, 5, 0x050608);
    gradient(0, 0, 0, 81, {0x71757b, 0x35383d, 0x292c2e, 0x151618});
    rect(2, 1, 596, 81, 4);
    cairo_fill(g);
    for (int x : {18, 582}) {
        for (int y : {15, 67}) {
            dot(x, y, 6, 0x030406);
            dot(x, y, 4, 0x65676a);
            box(x - 3, y - 1, 6, 2, 0, 0);
        }
    }
    for (int n = 0; n < 6; n++) {
        double x = 37 + n * 77;
        box(x, 9, 76, 66, 4, 0x08090a);
        box(x + 2, 11, 72, 61, 3, 0x24262b);
        box(x + 5, 14, 66, 49, 2, 0x070808);
        for (int row = 0; row < 5; row++)
            for (int col = 0; col < 7; col++)
                rect(x + 9 + col * 8 + (row % 2) * 3, 18 + row * 9, 5, 5, 1);
        color(0x33373a);
        cairo_fill(g);
        box(x + 6, 66, 32, 3, 1, 0x999ca0);
        if (sin(beat * 8 + k * 71 + n * 29) > -.45)
            led(x + 63, 67, n == 3 ? 0xffb545 : 0x94ee7f, 2.1);
    }
    box(511, 12, 51, 26, 4, 0x111318);
    label(to_string(100 + k), 516, 31, 16, 0xccccce, false, true);
    for (int j = 0; j < 2; j++)
        box(513, 46 + j * 14, 24, 9, 1, 0x060708);
    led(552, 57, k % 4 ? 0x45a4ff : orange, 4);
}
void rack(double x, double y, double s, double angle, int id) {
    save();
    move(x, y);
    scale(s);
    double a = cos(angle), b = sin(angle), e = .28;
    int side = b >= 0 ? 1 : -1;
    save();
    transform(-b, a * e, 0, 1, side * 324 * a, side * 324 * b * e);
    gradient(-470, 0, 470, 0, {0x101113, 0x2d3135, 0x141618});
    rect(-470, -675, 470, 1350);
    cairo_fill(g);
    for (int i = 0; i < 28; i++)
        box(-441 + i * 15, -630, 5, 1260, 2, 0x090b0c);
    pop();
    save();
    transform(a, b * e, -b, a * e, 0, -675);
    gradient(-320, 0, 0, -470, {0x54575b, 0x2e3136, 0x111315});
    rect(-324, -470, 648, 470);
    cairo_fill(g);
    for (int j = 0; j < 24; j++)
        box(-247, -400 + j * 14, 494, 6, 3, 0x161819);
    pop();
    save();
    transform(a, b * e, 0, 1, 0, 0);
    box(-324, -675, 648, 1350, 3, 0x08090b);
    for (int i : {-324, 300}) {
        gradient(i, 0, 24, 0, {0x282a2f, 0x77787a, 0x1e2023});
        rect(i, -675, 24, 1350);
        cairo_fill(g);
    }
    for (int j = 0; j < 15; j++) {
        save();
        move(-300, -619 + j * 85);
        panel(j + 15 * id);
        pop();
    }
    label("TANDEM  /  " + to_string(10 + id), -286, -639, 20, 0xb2b3b6, false, true);
    for (int n = 0; n < 8; n++)
        led(145 + n * 20, -646, n == 0 ? orange : 0x80ffbd, 3);
    pop();
    pop();
}
void terminal(double t) {
    save();
    move(540, 1260 + (1 - out(t, 1.5)) * 870);
    scale(.94 + .06 * out(t, 2.3));
    shadow(0, 174, 572, 124, .46);
    box(-484, -172, 968, 356, 42, 0x2c2a2a);
    box(-485, -183, 970, 356, 42, 0x0e0d0d);
    for (int i = 0; i < 3; i++)
        dot(-423 + i * 38, -126, 10, i == 0 ? orange : 0x454342);
    label("LINUX   /   SSH", 395 - 155, -116, 21, 0xa6a3a0, false, true);
    string run = "tandemd run --headless";
    int n = floor(run.size() * sat((beat - t - .4) / 2.1));
    label("$", -426, -8, 52, orange, false, true);
    label(run.substr(0, n), -368, -8, 52, bone, false, true);
    if (n < 22 || int(beat * 4) % 2)
        box(-366 + 31.3 * n, -49, 5, 55, 1, bone);
    if (beat > t + 2.6) {
        led(-411, 90, lime, 6);
        label("Listening on 127.0.0.1:8737", -375, 104, 43, lime, false, true);
    }
    pop();
}
void phone(string take, int n, double x, double y, double s, double tilt, double az) {
    char file[160];
    snprintf(file, sizeof file, "public/film/%s/%04d.jpg", take.c_str(), n);
    auto *f = fopen(file, "rb");
    if (!f) {
        perror(file);
        exit(1);
    }
    jpeg_decompress_struct jpg{};
    jpeg_error_mgr err;
    jpg.err = jpeg_std_error(&err);
    jpeg_create_decompress(&jpg);
    jpeg_stdio_src(&jpg, f);
    jpeg_read_header(&jpg, TRUE);
    jpg.out_color_space = JCS_EXT_BGRX;
    jpeg_start_decompress(&jpg);
    int w = jpg.output_width, h = jpg.output_height;
    vector<unsigned char> data(w * h * 4);
    while (jpg.output_scanline < jpg.output_height) {
        auto *row = data.data() + jpg.output_scanline * w * 4;
        jpeg_read_scanlines(&jpg, &row, 1);
    }
    jpeg_finish_decompress(&jpg);
    jpeg_destroy_decompress(&jpg);
    fclose(f);
    auto *image = cairo_image_surface_create_for_data(data.data(), CAIRO_FORMAT_RGB24, w, h, w * 4);
    save();
    move(x, y);
    scale(s);
    cairo_rotate(g, tilt);
    double z = sin(az), a = cos(az), e = .16;
    shadow(0, 625, 435, 72, .27);
    for (int i = 36; i > 0; i -= 2) {
        save();
        transform(a, z * e, 0, 1, i * z, i * e);
        rect(-299, -627, 598, 1254, 76);
        gradient(0, -626, 0, 1252, {0x999896, 0x333331, 0x888888, 0x232222, 0x111111, 0x9c9c9a, 0x333333});
        cairo_fill(g);
        pop();
    }
    transform(a, z * e, 0, 1, 0, 0);
    gradient(-300, -620, 600, 1240, {0xc3c3c4, 0x212224, 0xafadac, 0x595857, 0xcccaca});
    rect(-300, -627, 600, 1254, 76);
    cairo_fill(g);
    box(-296, -623, 592, 1246, 73, 0x090809);
    rect(-282, -609, 564, 1218, 60);
    cairo_clip(g);
    save();
    move(-282, -609);
    cairo_scale(g, 564. / w, 1218. / h);
    cairo_set_source_surface(g, image, 0, 0);
    cairo_pattern_set_filter(cairo_get_source(g), CAIRO_FILTER_GOOD);
    cairo_paint(g);
    pop();
    dot(0, -574, 14, 0x292727);
    dot(0, -574, 11, 0x030303);
    dot(3, -576, 3, 0x15161c);
    gradient(-270, -600, 670, 1150, {0xffffff, 0x000000});
    cairo_paint_with_alpha(g, .034);
    pop();
    cairo_surface_destroy(image);
}
void title() {
    auto *mask = cairo_image_surface_create(CAIRO_FORMAT_A8, 148, 46);
    auto *old = g;
    g = cairo_create(mask);
    label("Tandem", 74, 36, 40, 0xffffff, true, false, -.04);
    cairo_destroy(g);
    g = old;
    cairo_surface_flush(mask);
    auto *buf = cairo_image_surface_get_data(mask);
    for (int i = 0; i < 148; i++)
        for (int j = 0; j < 46; j++)
            if (buf[i + j * 148] > 77) {
                double u = out(68.8 + i * .014, .84);
                dot(540 + (i - 74) * 6.1, 163 + j * 6.1, 2.82 * u * (1 + .45 * sin(pi * u)), ink);
            }
    cairo_surface_destroy(mask);
}
void intro() {
    if (beat < 5) {
        field(0x070709, bone);
        glow(650, 1220, 1190, blue, .50);
        double u = out(-.5, 5.8), v = ease(4.2, 5);
        save();
        move(540 - 1170 * v, 1240 + 360 * (1 - u));
        cairo_rotate(g, -.105 + .12 * u);
        scale(1.45 - .61 * u - .05 * beat / 5);
        for (int j : {-1, 1, 0})
            rack(j * 788 + 190 * (1 - u), j * 64, j ? .98 : 1, .35 - .04 * beat, j + 1);
        pop();
        auto *p = cairo_pattern_create_linear(0, 0, 0, 740);
        stop(p, 0, 0);
        stop(p, .56, 0, .98);
        stop(p, 1, 0, 0);
        use(p);
        cairo_paint(g);
        words(0, 4.85, bone, "A whole rack", "of servers.");
    } else if (beat < 9) {
        field(blue, bone);
        double u = out(5, 2.7);
        mini(540 + 1160 * (1 - u), 1100 + 45 * sin(beat), 1.01 + .062 * (beat - 5), .69 - .145 * (beat - 5),
             .44 + .09 * (beat - 5));
        words(5, 8.9, bone, "Or one", "little box.");
    } else {
        field(ink, bone);
        glow(600, 890, 710, blue, .25);
        double u = ease(9, 10.3);
        mini(540, 1090 - 300 * u, 1.31 - .63 * u, .11 + .077 * (beat - 9), .8 - .047 * (beat - 9));
        terminal(9.1);
        words(9, 12.9, bone, "Run Tandem", "headless.");
        words(13, 16.9, bone, "Your Linux host,", "your agents,");
    }
}
void finale() {
    if (beat < 59) {
        int index = int((beat - 47) / 4);
        double t = 47 + 4 * index;
        Color backgrounds[] = {blue, lime, pink};
        field(backgrounds[index], index ? ink : bone);
        string takes[] = {"sessions", "running", "files"};
        string first[] = {"Reopen", "See what uses", "Send files"};
        string last[] = {"a terminal.", "the CPU.", "both ways."};
        words(t, t + 3.92, index ? ink : bone, first[index], last[index]);
        double f = out(t, 1.5), r = ease(t + 3.23, t + 4);
        for (int j : {-1, 1, 0}) {
            int k = (index + j + 3) % 3;
            double x = 540 + 796 * j + 796 * ((index == 0 ? 1 - f : 0) - r);
            double angle = .16 * ((index == 0 ? 1 - f : 0) - r) + .045 * sin(beat * 1.13) + j * .23;
            phone("pairs/" + takes[k], clamp(int((beat - t) * 44), 0, 180), x, 1140 + (x - 540) * .11,
                  1.04 - .13 * sat(abs(x - 540) / 796), angle, -.35 * cos((beat - t) * pi / 2));
        }
    } else if (beat < 66.5) {
        int i = clamp(int((beat - 59) / 2), 0, 3);
        Color palette[] = {0x111011, blue, lime, orange};
        field(palette[i], i < 2 ? bone : ink);
        double u = out(59, 2), v = ease(65, 66.5);
        rack(245 - 1100 * (1 - u + v), 1125, .72, .38 - .03 * (beat - 59), 1);
        mini(688 + 1030 * (1 - u + v), 1525, .84, .49 - .035 * (beat - 59), .5);
        phone("wall/agents-lime", int((beat - 59) * 22), 632, 1050 - 1640 * (1 - u + v), .84,
              .072 * sin(beat * .74), -.3 + .08 * (beat - 59));
        words(59.1, 66.1, i < 2 ? bone : ink, "No desktop", "required.");
    } else {
        field(bone, ink);
        double u = out(66.5, 2.4);
        title();
        double spin = ease(66.5, 68.8);
        phone("wall/ember", int((beat - 66.5) * 12), 414, 1040 + (1 - u) * 1200, .72, -.08 + .13 * (1 - u),
              1.43 * (1 - spin) + .2);
        mini(729 + 1050 * (1 - u), 1337, .635, .47 - .013 * (beat - 66.5), .56);
        if (beat >= 70)
            label("Headless", 540, 507 + 52 * (1 - out(70, 1.5)), 72, ink, true);
        if (beat >= 71)
            label("Linux servers. Android phones.", 540, 1650 + 40 * (1 - out(71, 1.5)), 47, ink, true);
        if (beat >= 72)
            label("Free and open source.", 540, 1716 + 40 * (1 - out(72, 1.3)), 37, ink, true);
        if (beat >= 73)
            label("App demo with sample data", 540, 1775, 25, 0x68625d, true, true);
    }
}
FT_Library lib;
cairo_font_face_t *font(const char *name) {
    FT_Face face;
    if (FT_New_Face(lib, name, 0, &face)) {
        fprintf(stderr, "Cannot load %s\n", name);
        exit(1);
    }
    return cairo_ft_font_face_create_for_ft_face(face, 0);
}
int main(int argc, char **argv) {
    if (argc < 2)
        return 1;
    FT_Init_FreeType(&lib);
    inter = font("public/fonts/inter.woff2");
    mono = font("public/fonts/mono.woff2");
    auto *film = cairo_image_surface_create(CAIRO_FORMAT_RGB24, 1080, 1920);
    g = cairo_create(film);
    int frame = atoi(argv[1]), end = argc > 2 ? atoi(argv[2]) : frame + 1;
    for (; frame < end; frame++) {
        beat = (frame / 60. - .2) * 126.9 / 60.;
        if (frame < 494)
            intro();
        else
            finale();
        cairo_surface_flush(film);
        if (argc == 2)
            cairo_surface_write_to_png(film, "out/frame.png");
        else if (fwrite(cairo_image_surface_get_data(film), 1080 * 1920 * 4, 1, stdout) != 1)
            return 2;
    }
}
