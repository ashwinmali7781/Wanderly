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

let getRecommendations = () => [];
try {
  ({ getRecommendations } = require("./utils/recommendation"));
} catch {
  console.warn("Recommendation system disabled");
}

/* ================= DATABASE ================= */
mongoose
  .connect(process.env.MONGO_URL)
  .then(() => console.log("✅ Connected to DB"))
  .catch(console.log);

/* ================= APP CONFIG ================= */
app.engine("ejs", ejsMate);
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

app.use(express.urlencoded({ extended: true }));
app.use(methodOverride("_method"));
app.use(express.static(path.join(__dirname, "public")));

/* ================= SESSION ================= */
app.use(
  session({
    secret: "thisshouldbeabettersecret",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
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

/* ================= ADMIN DASHBOARD ================= */
app.get("/admin/dashboard", isLoggedIn, async (req, res) => {
  const listingsPerDay = await Listing.aggregate([
    {
      $group: {
        _id: {
          $dateToString: { format: "%Y-%m-%d", date: "$createdAt" },
        },
        count: { $sum: 1 },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  const totalUsers = await User.countDocuments();
  const totalListings = await Listing.countDocuments();

  res.render("admin/dashboard", {
    listingsPerDay,
    totalUsers,
    totalListings,
  });
});

/* ================= LISTINGS ================= */

/* INDEX + SEARCH + FILTER + PAGINATION */
app.get("/listings", async (req, res) => {
  const { search = "", price = "" } = req.query;
  const page = parseInt(req.query.page) || 1;
  const limit = 6;
  const skip = (page - 1) * limit;

  let query = {};

  if (search) {
    query.$or = [
      { title: new RegExp(search, "i") },
      { location: new RegExp(search, "i") },
      { country: new RegExp(search, "i") },
    ];
  }

  if (price) {
    const [min, max] = price.split("-").map(Number);
    query.price = { $gte: min, $lte: max };
  }

  const totalListings = await Listing.countDocuments(query);
  const totalPages = Math.ceil(totalListings / limit);

  const allListings = await Listing.find(query)
    .skip(skip)
    .limit(limit);

  let recommendations = [];
  if (req.isAuthenticated()) {
    const user = await User.findById(req.user._id).populate("wishlist");
    recommendations = getRecommendations(user, allListings);
  }

  res.render("listings/index", {
    allListings,
    recommendations,
    currentPage: page,
    totalPages,
    search,
    price,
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

    if (req.file) {
      listing.image = {
        url: req.file.path,
        filename: req.file.filename,
      };
    }

    listing.owner = req.user._id;
    await listing.save();

    req.flash("success", "Listing created!");
    res.redirect("/listings");
  }
);

/* SHOW LISTING (WITH REVIEWS) */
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
    res.redirect(`/listings/${req.params.id}`);
  }
);

/* DELETE */
app.delete("/listings/:id", isLoggedIn, isOwner, async (req, res) => {
  await Listing.findByIdAndDelete(req.params.id);
  req.flash("success", "Listing deleted!");
  res.redirect("/listings");
});

// ================= MY LISTINGS =================
app.get("/my-listings", isLoggedIn, async (req, res) => {
  const listings = await Listing.find({ owner: req.user._id });
  res.render("listings/my", { listings });
});

/* ================= REVIEWS ================= */

/* CREATE REVIEW */
app.post("/listings/:id/reviews", isLoggedIn, async (req, res) => {
  const listing = await Listing.findById(req.params.id);
  if (!listing) throw new ExpressError(404, "Listing not found");

  const review = new Review(req.body.review);
  review.author = req.user._id;

  await review.save();

  listing.reviews.push(review);

  await listing.save({ validateBeforeSave: false });

  req.flash("success", "Review added!");
  res.redirect(`/listings/${listing._id}`);
});


/* ================= WISHLIST ================= */
app.post("/wishlist/:id", isLoggedIn, async (req, res) => {
  const user = await User.findById(req.user._id);
  const id = req.params.id;

  const index = user.wishlist.indexOf(id);
  index === -1 ? user.wishlist.push(id) : user.wishlist.splice(index, 1);

  await user.save();
  res.redirect(req.headers.referer || "/listings");
});

app.get("/wishlist", isLoggedIn, async (req, res) => {
  const user = await User.findById(req.user._id).populate("wishlist");
  res.render("users/wishlist", { listings: user.wishlist });
});

// ================= USER PROFILE =================
app.get("/users/:username", async (req, res) => {
  const { username } = req.params;

  const user = await User.findOne({ username });
  if (!user) throw new ExpressError(404, "User not found");

  const listings = await Listing.find({ owner: user._id });

  res.render("users/profile", {
    profileUser: user,
    listings,
  });
});

/* ================= AUTH ================= */

app.get("/register", (req, res) => res.render("users/register"));

app.post("/register", async (req, res) => {
  try {
    const hashed = await bcrypt.hash(req.body.password, 12);
    await User.create({
      username: req.body.username,
      email: req.body.email,
      password: hashed,
    });
    req.flash("success", "Account created!");
    res.redirect("/login");
  } catch {
    req.flash("error", "Email already registered");
    res.redirect("/register");
  }
});

app.get("/login", (req, res) => res.render("users/login"));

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

/* ================= LOGOUT ================= */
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

