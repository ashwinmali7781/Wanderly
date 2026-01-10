const mongoose = require("mongoose");

const UserSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
    },

    // 🔐 Password optional (Google users won't have one)
    password: {
      type: String,
      required: false,
    },

    // 🌐 Google OAuth ID
    googleId: {
      type: String,
      unique: true,
      sparse: true, // ✅ allows multiple null values
    },

    // 👤 Google profile image
    avatar: {
      type: String,
      default: "https://ui-avatars.com/api/?background=0D8ABC&color=fff",
    },

    // ❤️ Wishlist (Listing references)
    wishlist: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Listing",
      },
    ],

    // 🔐 ADMIN FLAG (for dashboard & moderation)
    isAdmin: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true, // ✅ enables createdAt & updatedAt (analytics-ready)
  }
);

module.exports = mongoose.model("User", UserSchema);
