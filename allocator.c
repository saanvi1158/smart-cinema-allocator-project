/*
 * Smart Cinema Allocator - simple C version
 * Uses only stdio.h, string.h and math.h
 * Concepts: functions, structures, pointers, arrays and loops
 *
 * Build:  gcc allocator.c -o allocator -lm
 * Run:    ./allocator
 */

#include <stdio.h>
#include <string.h>
#include <math.h>

#define ROWS 10
#define COLS 16
#define MAX_GROUP 8
#define IDEAL_ROW 6            /* row G is the best row */
#define FILM_COUNT 7
#define TIME_COUNT 5
#define STANDARD_PRICE 220
#define RECLINER_PRICE 480

/* ---------- structures ---------- */

struct Seat {
    int taken;        /* 1 = someone is sitting here */
    int recliner;     /* 1 = recliner seat (rows I and J) */
    int wheelchair;   /* 1 = wheelchair space (ends of row F) */
};

struct Film {
    char title[40];
    char genre[20];
    int hall;
};

struct Show {
    struct Film film;
    char time[6];
    struct Seat seats[ROWS][COLS];
};

struct Result {
    int row;          /* row index, 0 = A */
    int start;        /* first seat index */
    int count;        /* how many seats */
    double score;     /* out of 100 */
};

/* ---------- functions ---------- */

/* make a number from the film title and time, so every show looks different */
int make_seed(const char *title, const char *time) {
    int seed = 0;
    int i;
    for (i = 0; i < (int)strlen(title); i++) seed = seed + title[i];
    for (i = 0; i < (int)strlen(time); i++) seed = seed + time[i] * 3;
    return seed;
}

/* fill the hall: seat types and some taken seats */
void setup_show(struct Show *show, struct Film film, const char *time) {
    int r, c;
    int seed;

    show->film = film;
    strcpy(show->time, time);
    seed = make_seed(film.title, time);

    for (r = 0; r < ROWS; r++) {
        for (c = 0; c < COLS; c++) {
            struct Seat *s = &show->seats[r][c];   /* pointer to one seat */
            s->recliner = (r >= 8);
            s->wheelchair = (r == 5 && (c <= 1 || c >= COLS - 2));
            s->taken = ((r * 7 + c * 5 + seed) % 4 == 0);
        }
    }
}

/* how good one seat is: close to row G and close to the middle */
double seat_score(int row, int col) {
    return 100.0 - fabs(row - IDEAL_ROW) * 8.0 - fabs(col - 7.5) * 5.0;
}

/* the middle aisle splits seats 1-8 and 9-16 */
int same_side(int a, int b) {
    return (a < 8) == (b < 8);
}

/* look at every row and every start seat, keep the best block */
int find_best(struct Show *show, int group, struct Result *best) {
    int r, c, k;
    int found = 0;

    best->score = -1000.0;
    for (r = 0; r < ROWS; r++) {
        for (c = 0; c + group <= COLS; c++) {
            int free_block = 1;
            double total = 0.0;

            if (!same_side(c, c + group - 1)) continue;

            for (k = 0; k < group; k++) {
                if (show->seats[r][c + k].taken) {
                    free_block = 0;
                    break;
                }
                total = total + seat_score(r, c + k);
            }

            if (free_block && total / group > best->score) {
                best->row = r;
                best->start = c;
                best->count = group;
                best->score = total / group;
                found = 1;
            }
        }
    }
    return found;
}

/* 1 if this seat is part of the result */
int is_chosen(struct Result *res, int r, int c) {
    if (res == NULL) return 0;
    return r == res->row && c >= res->start && c < res->start + res->count;
}

/* draw the hall in the terminal */
void print_map(struct Show *show, struct Result *res) {
    int r, c;
    printf("\n          ========== SCREEN ==========\n\n");
    for (r = 0; r < ROWS; r++) {
        printf("  %c  ", 'A' + r);
        for (c = 0; c < COLS; c++) {
            struct Seat *s = &show->seats[r][c];
            char symbol = '.';
            if (s->recliner) symbol = 'R';
            if (s->wheelchair) symbol = 'W';
            if (s->taken) symbol = 'X';
            if (is_chosen(res, r, c)) symbol = '*';
            printf("%c ", symbol);
            if (c == 7) printf("   ");          /* the aisle */
        }
        printf(" %c\n", 'A' + r);
        if (r == 7) printf("\n");               /* gap before recliners */
    }
    printf("\n  . free   X taken   R recliner   W wheelchair   * yours\n");
}

/* add up the price of the chosen seats */
int total_price(struct Show *show, struct Result *res) {
    int k, total = 0;
    for (k = 0; k < res->count; k++) {
        if (show->seats[res->row][res->start + k].recliner) total = total + RECLINER_PRICE;
        else total = total + STANDARD_PRICE;
    }
    return total;
}

/* mark the chosen seats as taken */
void book_seats(struct Show *show, struct Result *res) {
    int k;
    for (k = 0; k < res->count; k++) {
        show->seats[res->row][res->start + k].taken = 1;
    }
}

/* print seat names like H9 H10 H11 */
void print_seats(struct Result *res) {
    int k;
    for (k = 0; k < res->count; k++) {
        printf("%c%d ", 'A' + res->row, res->start + k + 1);
    }
}

/* ---------- main ---------- */

int main(void) {
    struct Film films[FILM_COUNT] = {
        { "Salt Moon",        "Drama",         1 },
        { "The Quiet Engine", "Thriller",      3 },
        { "Paper Lanterns",   "Family",        2 },
        { "Northbound",       "Road movie",    4 },
        { "Glass Orchard",    "Romance",       2 },
        { "Low Tide",         "Coming of age", 1 },
        { "Velvet Hour",      "Music",         5 },
    };
    char times[TIME_COUNT][6] = { "13:15", "16:40", "19:10", "21:30", "23:55" };

    struct Show show;
    struct Result best;
    int film_choice, time_choice, group, i;
    char answer;

    printf("=====================================\n");
    printf("       SMART CINEMA ALLOCATOR\n");
    printf("=====================================\n\n");

    for (i = 0; i < FILM_COUNT; i++) {
        printf("  %d. %-18s %-14s Hall %d\n", i + 1, films[i].title, films[i].genre, films[i].hall);
    }
    printf("\nPick a film (1-%d): ", FILM_COUNT);
    if (scanf("%d", &film_choice) != 1 || film_choice < 1 || film_choice > FILM_COUNT) {
        printf("Not a valid film.\n");
        return 1;
    }

    printf("\n");
    for (i = 0; i < TIME_COUNT; i++) printf("  %d. %s\n", i + 1, times[i]);
    printf("\nPick a showtime (1-%d): ", TIME_COUNT);
    if (scanf("%d", &time_choice) != 1 || time_choice < 1 || time_choice > TIME_COUNT) {
        printf("Not a valid time.\n");
        return 1;
    }

    setup_show(&show, films[film_choice - 1], times[time_choice - 1]);
    print_map(&show, NULL);

    printf("\nHow many people? (1-%d): ", MAX_GROUP);
    if (scanf("%d", &group) != 1 || group < 1 || group > MAX_GROUP) {
        printf("Group must be 1 to %d.\n", MAX_GROUP);
        return 1;
    }

    if (!find_best(&show, group, &best)) {
        printf("\nSorry, no %d seats side by side for this show.\n", group);
        return 0;
    }

    print_map(&show, &best);
    printf("\nBest seats: ");
    print_seats(&best);
    printf("\nScore: %.0f / 100\n", best.score);
    printf("Total: Rs %d\n", total_price(&show, &best));

    printf("\nBook these seats? (y/n): ");
    scanf(" %c", &answer);
    if (answer == 'y' || answer == 'Y') {
        book_seats(&show, &best);
        printf("\n------------- TICKET -------------\n");
        printf("  Film : %s\n", show.film.title);
        printf("  Time : %s   Hall %d\n", show.time, show.film.hall);
        printf("  Seats: ");
        print_seats(&best);
        printf("\n  Total: Rs %d\n", total_price(&show, &best));
        printf("----------------------------------\n");
    } else {
        printf("No problem, nothing booked.\n");
    }
    return 0;
}