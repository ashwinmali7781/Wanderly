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
const { hasGoogleOAuthConfig } = require("./config/passport");

const multer = require("multer");
const { storage } = require("./cloudinary");
const upload = multer({ storage });

const Listing = require("./models/listing");
const User = require("./models/user");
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
app.use(express.json());
app.use(methodOverride("_method"));
app.use(express.static(path.join(__dirname, "public")));

/* ================= SESSION ================= */
app.set("trust proxy", 1);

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

/* ================= HELPERS ================= */
const isLoggedIn = (req, res, next) => {
  if (!req.isAuthenticated()) {
    if (req.path.startsWith("/api/")) {
      return res.status(401).json({ error: "Authentication required" });
    }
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

const buildListingQuery = query => {
  const mongoQuery = {};

  if (query.search) {
    const regex = new RegExp(query.search.trim(), "i");
    mongoQuery.$or = [
      { title: regex },
      { location: regex },
      { country: regex },
      { description: regex },
    ];
  }

  if (query.maxPrice) {
    mongoQuery.price = { $lte: Number(query.maxPrice) };
  }

  return mongoQuery;
};

/* ================= HOME ================= */
app.get("/", (req, res) => {
  res.redirect("/listings");
});

/* ================= LISTINGS ================= */
app.get("/listings", async (req, res) => {
  const page = Math.max(Number(req.query.page) || 1, 1);
  const limit = 9;
  const skip = (page - 1) * limit;
  const mongoQuery = buildListingQuery(req.query);

  const [allListings, totalCount] = await Promise.all([
    Listing.find(mongoQuery).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Listing.countDocuments(mongoQuery),
  ]);

  const totalPages = Math.max(Math.ceil(totalCount / limit), 1);

  res.render("listings/index", {
    allListings,
    currentPage: page,
    totalPages,
    search: req.query.search || "",
    price: req.query.maxPrice || "",
  });
});

app.get("/listings/new", isLoggedIn, (req, res) => {
  res.render("listings/new");
});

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

app.get("/listings/:id/edit", isLoggedIn, isOwner, async (req, res) => {
  const listing = await Listing.findById(req.params.id);
  res.render("listings/edit", { listing });
});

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

app.delete("/listings/:id", isLoggedIn, isOwner, async (req, res) => {
  await Listing.findByIdAndDelete(req.params.id);
  req.flash("success", "Listing deleted!");
  res.redirect("/listings");
});

app.get("/my-listings", isLoggedIn, async (req, res) => {
  const listings = await Listing.find({ owner: req.user._id });
  res.render("listings/my", { listings });
});

/* ================= WISHLIST ================= */

app.get("/wishlist", isLoggedIn, async (req, res) => {
  const user = await User.findById(req.user._id).populate("wishlist");
  res.render("users/wishlist", { wishlist: user.wishlist });
});

app.post("/wishlist/:id", isLoggedIn, async (req, res) => {
  await User.findByIdAndUpdate(req.user._id, {
    $addToSet: { wishlist: req.params.id },
  });
  req.flash("success", "Added to wishlist");
  res.redirect("back");
});

app.delete("/wishlist/:id", isLoggedIn, async (req, res) => {
  await User.findByIdAndUpdate(req.user._id, {
    $pull: { wishlist: req.params.id },
  });
  req.flash("success", "Removed from wishlist");
  res.redirect("back");
});

/* ================= AUTH ================= */
app.get("/login", (req, res) => res.render("users/login"));
app.get("/register", (req, res) => res.render("users/register"));

app.post("/register", async (req, res) => {
  const { username, email, password } = req.body;
  const existingUser = await User.findOne({ $or: [{ username }, { email }] });

  if (existingUser) {
    req.flash("error", "Username or email already exists");
    return res.redirect("/register");
  }

  const hashedPassword = await bcrypt.hash(password, 12);
  const user = new User({ username, email, password: hashedPassword });
  await user.save();

  req.login(user, err => {
    if (err) throw err;
    req.flash("success", "Welcome to Wanderly!");
    res.redirect("/listings");
  });
});

app.post("/login", async (req, res) => {
  const user = await User.findOne({ username: req.body.username });
  if (!user) {
    req.flash("error", "Invalid credentials");
    return res.redirect("/login");
  }

  const valid = await bcrypt.compare(req.body.password, user.password || "");
  if (!valid) {
    req.flash("error", "Invalid credentials");
    return res.redirect("/login");
  }

  req.login(user, err => {
    if (err) throw err;
    res.redirect("/listings");
  });
});

app.get("/auth/google", (req, res, next) => {
  if (!hasGoogleOAuthConfig) {
    req.flash("error", "Google login is not configured on this server");
    return res.redirect("/login");
  }
  return passport.authenticate("google", { scope: ["profile", "email"] })(req, res, next);
});

app.get("/auth/google/callback", (req, res, next) => {
  if (!hasGoogleOAuthConfig) {
    req.flash("error", "Google login is not configured on this server");
    return res.redirect("/login");
  }
  return passport.authenticate("google", { failureRedirect: "/login" })(req, res, next);
}, (req, res) => res.redirect("/listings"));

app.post("/logout", (req, res, next) => {
  req.logout(err => {
    if (err) return next(err);
    res.redirect("/login");
  });
});

/* ================= MERN-READY JSON APIs ================= */
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", service: "wanderly-api" });
});

app.get("/api/listings", async (req, res) => {
  const page = Math.max(Number(req.query.page) || 1, 1);
  const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 50);
  const skip = (page - 1) * limit;
  const mongoQuery = buildListingQuery(req.query);

  const [items, total] = await Promise.all([
    Listing.find(mongoQuery).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Listing.countDocuments(mongoQuery),
  ]);

  res.json({
    page,
    limit,
    total,
    totalPages: Math.max(Math.ceil(total / limit), 1),
    items,
  });
});

app.post("/api/listings", isLoggedIn, async (req, res) => {
  const { title, description, price, location, country } = req.body;
  const listing = new Listing({
    title,
    description,
    price,
    location,
    country,
    owner: req.user._id,
  });

  await listing.save();
  res.status(201).json({ message: "Listing created", item: listing });
});

app.get("/api/listings/stats/overview", async (req, res) => {
  const [totalListings, averagePriceByCountry] = await Promise.all([
    Listing.countDocuments(),
    Listing.aggregate([
      { $match: { price: { $ne: null } } },
      {
        $group: {
          _id: "$country",
          averagePrice: { $avg: "$price" },
          count: { $sum: 1 },
        },
      },
      { $sort: { count: -1 } },
      { $limit: 5 },
    ]),
  ]);

  res.json({ totalListings, averagePriceByCountry });
});

/* ================= ERROR ================= */
app.use((req, res, next) => {
  next(new ExpressError(404, "Page not found"));
});

app.use((err, req, res, next) => {
  if (req.path.startsWith("/api/")) {
    return res.status(err.statusCode || 500).json({
      error: err.message || "Something went wrong",
    });
  }

  res.status(err.statusCode || 500).render("error", {
    message: err.message || "Something went wrong",
  });
});

/* ================= SERVER ================= */
const PORT = process.env.PORT || 8080;
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});
