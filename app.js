require("dotenv").config();

const express = require("express");
const app = express();

const mongoose = require("mongoose");
const path = require("path");
const methodOverride = require("method-override");
const ejsMate = require("ejs-mate");
const bcrypt = require("bcrypt");

const session = require("express-session");
const flash = require("connect-flash");

const passport = require("passport");
require("./config/passport");

const multer = require("multer");
const { storage } = require("./cloudinary");
const upload = multer({ storage });

const Listing = require("./models/listing");
const User = require("./models/user");
const Review = require("./models/review");
const ExpressError = require("./utils/ExpressError");

/* ================= DATABASE ================= */
mongoose
  .connect(process.env.MONGO_URL)
  .then(() => console.log("✅ Connected to DB"))
  .catch(err => console.error(err));

/* ================= APP CONFIG ================= */
app.engine("ejs", ejsMate);
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

app.use(express.urlencoded({ extended: true }));
app.use(methodOverride("_method"));
app.use(express.static(path.join(__dirname, "public")));

/* ================= SESSION ================= */
app.set("trust proxy", 1); // REQUIRED for Render

app.use(
  session({
    secret: process.env.SESSION_SECRET || "fallbacksecret",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      maxAge: 1000 * 60 * 60 * 24 * 7,
    },
  })
);

app.use(flash());

/* ================= PASSPORT ================= */
app.use(passport.initialize());
app.use(passport.session());

/* ================= LOCALS ================= */
app.use((req, res, next) => {
  res.locals.currentUser = req.user || null;
  res.locals.success = req.flash("success");
  res.locals.error = req.flash("error");
  next();
});

app.use((req, res, next) => {
  res.locals.recommendations = [];
  res.locals.currentPage = 1;
  res.locals.totalPages = 1;
  res.locals.search = "";
  res.locals.price = "";
  next();
});

/* ================= MIDDLEWARE ================= */
const isLoggedIn = (req, res, next) => {
  if (!req.isAuthenticated()) {
    req.flash("error", "You must be logged in first");
    return res.redirect("/login");
  }
  next();
};

const isOwner = async (req, res, next) => {
  const listing = await Listing.findById(req.params.id);
  if (!listing) throw new ExpressError(404, "Listing not found");

  if (!listing.owner.equals(req.user._id)) {
    req.flash("error", "You do not have permission");
    return res.redirect(`/listings/${req.params.id}`);
  }
  next();
};

/* ================= HOME ================= */
app.get("/", (req, res) => {
  res.redirect("/listings");
});

/* ================= LISTINGS (FIXED) ================= */
app.get("/listings", async (req, res) => {
  const allListings = await Listing.find({});

  res.render("listings/index", {
    allListings,
    recommendations: [],
    currentPage: 1,
    totalPages: 1,
    search: "",
    price: ""
  });
});

/* NEW LISTING */
app.get("/listings/new", isLoggedIn, (req, res) => {
  res.render("listings/new");
});

/* CREATE LISTING */
app.post(
  "/listings",
  isLoggedIn,
  upload.single("listing[image]"),
  async (req, res) => {
    const listing = new Listing(req.body.listing);
    listing.owner = req.user._id;

    if (req.file) {
      listing.image = {
        url: req.file.path,
        filename: req.file.filename,
      };
    }

    await listing.save();
    req.flash("success", "Listing created!");
    res.redirect("/listings");
  }
);

/* SHOW LISTING */
app.get("/listings/:id", async (req, res) => {
  const listing = await Listing.findById(req.params.id)
    .populate("owner")
    .populate({
      path: "reviews",
      populate: { path: "author" },
    });

  if (!listing) throw new ExpressError(404, "Listing not found");
  res.render("listings/show", { listing });
});

/* EDIT */
app.get("/listings/:id/edit", isLoggedIn, isOwner, async (req, res) => {
  const listing = await Listing.findById(req.params.id);
  res.render("listings/edit", { listing });
});

/* UPDATE */
app.put(
  "/listings/:id",
  isLoggedIn,
  isOwner,
  upload.single("listing[image]"),
  async (req, res) => {
    const listing = await Listing.findByIdAndUpdate(
      req.params.id,
      req.body.listing,
      { new: true }
    );

    if (req.file) {
      listing.image = {
        url: req.file.path,
        filename: req.file.filename,
      };
      await listing.save();
    }

    req.flash("success", "Listing updated!");
    res.redirect(`/listings/${listing._id}`);
  }
);

/* DELETE */
app.delete("/listings/:id", isLoggedIn, isOwner, async (req, res) => {
  await Listing.findByIdAndDelete(req.params.id);
  req.flash("success", "Listing deleted!");
  res.redirect("/listings");
});

/* ================= MY LISTINGS ================= */
app.get("/my-listings", isLoggedIn, async (req, res) => {
  const listings = await Listing.find({ owner: req.user._id });
  res.render("listings/my", { listings });
});

/* ================= AUTH ================= */
app.get("/login", (req, res) => res.render("users/login"));
app.get("/register", (req, res) => res.render("users/register"));

app.post("/login", async (req, res, next) => {
  const user = await User.findOne({ username: req.body.username });
  if (!user) return res.redirect("/login");

  const valid = await bcrypt.compare(req.body.password, user.password);
  if (!valid) return res.redirect("/login");

  req.login(user, err => {
    if (err) return next(err);
    res.redirect("/listings");
  });
});

/* ================= GOOGLE AUTH ================= */
app.get(
  "/auth/google",
  passport.authenticate("google", { scope: ["profile", "email"] })
);

app.get(
  "/auth/google/callback",
  passport.authenticate("google", { failureRedirect: "/login" }),
  (req, res) => res.redirect("/listings")
);

/* LOGOUT */
app.post("/logout", (req, res) => {
  req.logout(() => res.redirect("/login"));
});

/* ================= ERROR ================= */
app.use((err, req, res, next) => {
  res.status(err.statusCode || 500).render("error", {
    message: err.message || "Something went wrong",
  });
});

/* ================= SERVER ================= */
const PORT = process.env.PORT || 8080;
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});

