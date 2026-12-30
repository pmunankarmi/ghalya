(function () {
  "use strict";

  var applicationCookieName = "mt_ghalya_application";
  var applicationStorageKey = "mt-ghalya-application";
  var applicationState = readApplicationState();

  // Prefer local storage: the cookie can omit the content idea when it is too long.
  function readApplicationState() {
    var savedValue = "";

    try {
      savedValue = window.localStorage.getItem(applicationStorageKey) || "";
    } catch (error) {
      savedValue = "";
    }

    if (!savedValue) {
      var cookieMatch = document.cookie.match(
        new RegExp("(?:^|; )" + applicationCookieName + "=([^;]*)"),
      );
      savedValue = cookieMatch ? decodeURIComponent(cookieMatch[1]) : "";
    }

    try {
      return savedValue ? JSON.parse(savedValue) : {};
    } catch (error) {
      return {};
    }
  }

  // Save to a cookie on hosted pages and local storage for direct file previews.
  function writeApplicationState() {
    var savedValue = JSON.stringify(applicationState);
    var cookieValue = encodeURIComponent(savedValue);

    // Browsers reject cookies over about 4 KB, and Arabic text encodes to six
    // characters per letter. PHP only needs the profile step from the cookie.
    if (cookieValue.length > 3800) {
      cookieValue = encodeURIComponent(
        JSON.stringify(applicationState, function (key, value) {
          return key === "content_idea" ? undefined : value;
        }),
      );
    }

    document.cookie =
      applicationCookieName +
      "=" +
      cookieValue +
      "; max-age=2592000; path=/; SameSite=Lax";

    try {
      window.localStorage.setItem(applicationStorageKey, savedValue);
    } catch (error) {
      // Cookie storage remains available when local storage is restricted.
    }
  }

  // Remove both storage copies after a confirmed server-side submission.
  function clearApplicationState() {
    applicationState = {};
    document.cookie =
      applicationCookieName +
      "=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; SameSite=Lax";

    try {
      window.localStorage.removeItem(applicationStorageKey);
    } catch (error) {
      // The expired cookie is enough when local storage is unavailable.
    }
  }

  function getApplicationStepKey() {
    var stepClass = Array.from(document.body.classList).find(
      function (className) {
        return className.indexOf("mt-step-") === 0;
      },
    );

    return document.documentElement.lang + ":" + (stepClass || "application");
  }

  function collectFormValues(form) {
    var values = {};

    form
      .querySelectorAll("input[name], select[name], textarea[name]")
      .forEach(function (control) {
        var name = control.name;

        // This transport-only field is generated from applicationState below.
        if (name === "application_data") {
          return;
        }

        if (control.type === "radio") {
          if (!(name in values)) {
            values[name] = "";
          }

          if (control.checked) {
            values[name] = control.value;
          }
        } else if (control.type === "checkbox") {
          if (!Array.isArray(values[name])) {
            values[name] = [];
          }

          if (control.checked) {
            values[name].push(control.value);
          }
        } else {
          values[name] = control.value;
        }
      });

    return values;
  }

  function saveApplicationForm(form) {
    applicationState[getApplicationStepKey()] = collectFormValues(form);
    writeApplicationState();
  }

  function restoreApplicationForm(form) {
    var values = applicationState[getApplicationStepKey()];
    var addLinkButton = form.querySelector("[data-mt-add-link]");

    if (!values) {
      return;
    }

    // Recreate any extra portfolio fields before restoring their values.
    Object.keys(values)
      .filter(function (name) {
        return /^brand_content_url_\d+$/.test(name);
      })
      .sort()
      .forEach(function (name) {
        if (
          addLinkButton &&
          !form.querySelector('[name="' + name + '"]') &&
          typeof addLinkButton.mtAddPortfolioField === "function"
        ) {
          addLinkButton.mtAddPortfolioField(false, false);
        }
      });

    form
      .querySelectorAll("input[name], select[name], textarea[name]")
      .forEach(function (control) {
        var savedValue = values[control.name];

        if (typeof savedValue === "undefined") {
          return;
        }

        if (control.type === "radio") {
          control.checked = savedValue === control.value;
        } else if (control.type === "checkbox") {
          control.checked =
            Array.isArray(savedValue) && savedValue.indexOf(control.value) >= 0;
        } else {
          control.value = savedValue;
        }
      });
  }

  // Keep the rendered tier fields aligned with the profile-based PHP assignment.
  function updateAssignedTier(form) {
    var tierOptions = form.getAttribute("data-mt-tier-options");
    var tiers = [];
    var language = document.documentElement.lang === "ar" ? "ar" : "en";

    if (tierOptions) {
      try {
        tiers = JSON.parse(tierOptions);
      } catch (error) {
        tiers = [];
      }
    }

    if (!Array.isArray(tiers)) {
      tiers = [];
    }

    var selectedIndex = parseInt(
      form.getAttribute("data-mt-assigned-tier-index") || "0",
      10,
    );
    var selectedTier = Number.isNaN(selectedIndex)
      ? tiers[0]
      : tiers[selectedIndex];

    if (!selectedTier) {
      return;
    }

    var label = String(selectedTier.label || "");
    var amount = String(selectedTier.reward_amount || "");
    var creatorLabel = form.getAttribute("data-mt-creator-label") || "";
    var displayName =
      language === "ar"
        ? (creatorLabel + " " + label).trim()
        : (label + " " + creatorLabel).trim();
    var badgePrefix = (form.getAttribute("data-mt-badge-prefix") || "").trim();

    if (badgePrefix && displayName && displayName.indexOf(badgePrefix) < 0) {
      displayName = badgePrefix + " · " + displayName;
    }

    var nameNode = form.querySelector("[data-mt-tier-name]");
    var amountNode = form.querySelector("[data-mt-tier-amount]");
    var valueField = form.querySelector("[data-mt-tier-value]");
    var amountField = form.querySelector("[data-mt-tier-amount-value]");

    if (nameNode) {
      nameNode.textContent = displayName;
    }

    if (amountNode && amount) {
      amountNode.textContent = amount;
    }

    if (valueField) {
      valueField.value = label;
    }

    if (amountField && amount) {
      amountField.value = amount;
    }
  }

  // Keep responsive homepage tier tabs aligned without saving an application value.
  function setupTierChoices() {
    var buttons = Array.from(document.querySelectorAll("[data-mt-tier-choice]"));

    if (!buttons.length) {
      return;
    }

    var syncingTabs = false;

    function showChoiceInBothLayouts(tierIndex) {
      if (typeof window.bootstrap === "undefined" || !window.bootstrap.Tab) {
        return;
      }

      syncingTabs = true;

      buttons.forEach(function (button) {
        if (button.getAttribute("data-mt-tier-index") === String(tierIndex)) {
          window.bootstrap.Tab.getOrCreateInstance(button).show();
        }
      });

      syncingTabs = false;
    }

    buttons.forEach(function (button) {
      button.addEventListener("shown.bs.tab", function () {
        if (!syncingTabs) {
          showChoiceInBothLayouts(button.getAttribute("data-mt-tier-index"));
        }
      });
    });

    // Remove selections saved by older theme versions without touching form data.
    if (
      Object.prototype.hasOwnProperty.call(
        applicationState,
        "en:mt-selected-tier",
      ) ||
      Object.prototype.hasOwnProperty.call(
        applicationState,
        "ar:mt-selected-tier",
      )
    ) {
      delete applicationState["en:mt-selected-tier"];
      delete applicationState["ar:mt-selected-tier"];
      writeApplicationState();
    }
  }

  // Show the bottom Join button on larger screens once the hero button scrolls away.
  function setupStickyJoin() {
    var stickyJoin = document.querySelector("[data-mt-sticky-join]");
    var heroJoin = document.querySelector("[data-mt-hero-join]");

    if (!stickyJoin || !heroJoin || !("IntersectionObserver" in window)) {
      return;
    }

    new IntersectionObserver(function (entries) {
      var entry = entries[entries.length - 1];
      stickyJoin.classList.toggle(
        "mt-is-visible",
        !entry.isIntersecting && entry.boundingClientRect.top < 0,
      );
    }).observe(heroJoin);
  }

  // Refresh the character count and the empty-date placeholder.
  function updateFieldHints(form) {
    form.querySelectorAll("[data-mt-char-count]").forEach(function (counter) {
      var field = document.getElementById(
        counter.getAttribute("data-mt-char-count"),
      );

      if (field) {
        counter.textContent = field.value.length + " / " + field.maxLength;
      }
    });

    form.querySelectorAll("[data-mt-date-field]").forEach(function (wrapper) {
      var input = wrapper.querySelector("input");
      wrapper.classList.toggle("mt-is-empty", !input.value);
    });
  }

  // The server adds this flag only after PHP has sent the application.
  if (new URLSearchParams(window.location.search).get("submitted") === "1") {
    clearApplicationState();
  }

  // Keep the footer year current without editing each language version.
  document.querySelectorAll("[data-mt-year]").forEach(function (node) {
    node.textContent = new Date().getFullYear();
  });

  setupTierChoices();
  setupStickyJoin();

  // Reveal key page sections as they enter the viewport.
  if (typeof window.AOS !== "undefined") {
    window.AOS.init({
      duration: 420,
      easing: "ease-out-cubic",
      offset: 24,
      once: true,
      debounceDelay: 100,
      throttleDelay: 150,
      disableMutationObserver: true,
      disable: function () {
        return (
          window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
          window.matchMedia("(max-width: 767.98px)").matches
        );
      },
    });

    // Recalculate positions after fonts and images have finished loading.
    window.addEventListener("load", function () {
      window.AOS.refresh();
    });
  }

  // Count impact figures once when their cards enter the viewport.
  var impactCounters = document.querySelectorAll("[data-mt-counter]");
  if (impactCounters.length) {
    var reduceCounterMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    function normaliseCounterDigits(value) {
      return value
        .replace(/[٠-٩]/g, function (digit) {
          return String("٠١٢٣٤٥٦٧٨٩".indexOf(digit));
        })
        .replace(/[۰-۹]/g, function (digit) {
          return String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit));
        });
    }

    function animateCounter(counter) {
      if (counter.dataset.mtCounterStarted === "true") {
        return;
      }

      counter.dataset.mtCounterStarted = "true";
      var originalValue = counter.dataset.mtCounterValue || counter.textContent;
      var parsedValue = normaliseCounterDigits(originalValue.trim()).match(
        /^([^0-9]*)([0-9][0-9,.]*)(.*)$/,
      );

      if (!parsedValue || reduceCounterMotion) {
        counter.textContent = originalValue;
        return;
      }

      var numberText = parsedValue[2];
      var target = Number(numberText.replace(/,/g, ""));
      if (!Number.isFinite(target)) {
        counter.textContent = originalValue;
        return;
      }

      var decimalPoint = numberText.lastIndexOf(".");
      var decimals = decimalPoint >= 0 ? numberText.length - decimalPoint - 1 : 0;
      var hasGrouping = numberText.indexOf(",") >= 0;
      var prefix = parsedValue[1];
      var suffix = parsedValue[3];
      var duration = 1400;
      var startTime;

      function formatCounterValue(value) {
        if (hasGrouping) {
          return value.toLocaleString("en-US", {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
          });
        }

        return decimals ? value.toFixed(decimals) : String(Math.round(value));
      }

      function drawCounterFrame(timestamp) {
        if (!startTime) {
          startTime = timestamp;
        }

        var progress = Math.min((timestamp - startTime) / duration, 1);
        var easedProgress = 1 - Math.pow(1 - progress, 3);
        var currentValue = target * easedProgress;
        counter.textContent =
          prefix + formatCounterValue(currentValue) + suffix;

        if (progress < 1) {
          window.requestAnimationFrame(drawCounterFrame);
        } else {
          counter.textContent = originalValue;
        }
      }

      counter.textContent = prefix + formatCounterValue(0) + suffix;
      window.requestAnimationFrame(drawCounterFrame);
    }

    if ("IntersectionObserver" in window && !reduceCounterMotion) {
      var impactObserver = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              animateCounter(entry.target);
              impactObserver.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.35 },
      );

      impactCounters.forEach(function (counter) {
        impactObserver.observe(counter);
      });
    } else {
      impactCounters.forEach(function (counter) {
        animateCounter(counter);
      });
    }
  }

  // Validate each application step before opening the next page.
  if (
    typeof window.jQuery !== "undefined" &&
    typeof window.jQuery.fn.validate === "function"
  ) {
    var $ = window.jQuery;
    var isArabic = document.documentElement.lang === "ar";

    $.validator.addMethod(
      "instagramHandle",
      function (value, element) {
        return this.optional(element) || /^@[A-Za-z0-9._]{1,30}$/.test(value);
      },
      isArabic
        ? "يرجى إدخال اسم مستخدم إنستغرام صحيح يبدأ بعلامة @."
        : "Enter a valid Instagram handle beginning with @.",
    );

    if (isArabic) {
      $.extend($.validator.messages, {
        required: "هذا الحقل مطلوب.",
        email: "يرجى إدخال بريد إلكتروني صحيح.",
        url: "يرجى إدخال رابط صحيح يبدأ بـ http:// أو https://.",
        minlength: $.validator.format("يرجى إدخال {0} أحرف على الأقل."),
      });
    }

    $(".mt-js-form").each(function () {
      $(this).validate({
        rules: {
          instagram: {
            instagramHandle: true,
          },
        },
        errorClass: "mt-field-error",
        validClass: "mt-field-valid",
        errorElement: "span",
        focusInvalid: false,
        highlight: function (element) {
          $(element).addClass("mt-is-invalid");
        },
        unhighlight: function (element) {
          $(element).removeClass("mt-is-invalid");
        },
        errorPlacement: function (error, element) {
          var agreement = element.closest(".mt-agree");
          var choices = element.closest(".mt-chip-row");
          var dateField = element.closest(".mt-date-field");

          if (agreement.length) {
            error.insertAfter(agreement);
          } else if (choices.length) {
            error.insertAfter(choices);
          } else if (dateField.length) {
            error.insertAfter(dateField);
          } else {
            error.insertAfter(element);
          }
        },
        submitHandler: function (form) {
          saveApplicationForm(form);

          if (form.hasAttribute("data-mt-sendmail")) {
            var applicationField = form.querySelector(
              '[name="application_data"]',
            );

            if (applicationField) {
              applicationField.value = JSON.stringify(applicationState);
            }

            // Native submission avoids running the jQuery handler a second time.
            form.submit();
            return;
          }

          var nextPage =
            form.getAttribute("data-mt-next") || form.getAttribute("action");

          if (nextPage) {
            window.location.href = nextPage;
          }
        },
      });
    });
  }

  // Add optional portfolio URL fields without reloading the Work page.
  document.querySelectorAll("[data-mt-add-link]").forEach(function (button) {
    var container = document.getElementById(
      button.getAttribute("aria-controls"),
    );
    var linkCount = 1;

    if (!container) {
      return;
    }

    function addPortfolioField(shouldFocus, shouldSave) {
      linkCount += 1;

      var field = document.createElement("div");
      var label = document.createElement("label");
      var input = document.createElement("input");
      var inputId = "brand-content-extra-" + linkCount;

      field.className = "mt-field mt-extra-link-field";
      label.className = "mt-label";
      label.htmlFor = inputId;
      label.textContent = button.getAttribute("data-mt-label");

      input.className = "mt-input";
      input.id = inputId;
      input.name = "brand_content_url_" + linkCount;
      input.type = "url";
      input.placeholder = button.getAttribute("data-mt-placeholder");

      field.appendChild(label);
      field.appendChild(input);
      container.appendChild(field);

      // Register the additional URL with the active validator.
      if (
        typeof window.jQuery !== "undefined" &&
        typeof window.jQuery.fn.validate === "function"
      ) {
        window.jQuery(input).rules("add", {
          url: true,
        });
      }

      if (shouldSave) {
        saveApplicationForm(button.closest("form"));
      }

      if (shouldFocus) {
        input.focus();
      }
    }

    button.mtAddPortfolioField = addPortfolioField;

    button.addEventListener("click", function () {
      addPortfolioField(true, true);
    });
  });

  // Restore saved values, then keep them current as the user edits each step.
  document.querySelectorAll(".mt-js-form").forEach(function (form) {
    restoreApplicationForm(form);
    updateAssignedTier(form);
    updateFieldHints(form);

    form.addEventListener("input", function () {
      saveApplicationForm(form);
      updateFieldHints(form);
    });

    form.addEventListener("change", function () {
      saveApplicationForm(form);
      updateFieldHints(form);
    });

    form.addEventListener("submit", function () {
      saveApplicationForm(form);
    });
  });

  // Turn each partner strip into a touch-friendly logo carousel.
  if (typeof window.Swiper !== "undefined") {
    document.querySelectorAll(".mt-partner-swiper").forEach(function (slider) {
      var reduceMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;

      var partnerSwiper = new window.Swiper(slider, {
        slidesPerView: 4.35,
        spaceBetween: 8,
        grabCursor: true,
        loop: true,
        speed: 850,
        watchOverflow: false,
        autoplay: reduceMotion
          ? false
          : {
              delay: 1800,
              disableOnInteraction: false,
              pauseOnMouseEnter: true,
            },
        freeMode: {
          enabled: true,
          momentumRatio: 0.65,
        },
        breakpoints: {
          576: {
            slidesPerView: 4.6,
            spaceBetween: 12,
          },
          992: {
            slidesPerView: 5,
            spaceBetween: 16,
            freeMode: false,
          },
        },
      });

      if (reduceMotion || !partnerSwiper.autoplay) {
        return;
      }

      var isCarouselVisible = false;
      var isPageScrolling = false;
      var scrollTimer;

      // Only run autoplay while the carousel can be seen and scrolling is idle.
      function updateCarouselMotion() {
        if (
          isCarouselVisible &&
          !isPageScrolling &&
          document.visibilityState === "visible"
        ) {
          partnerSwiper.autoplay.start();
        } else {
          partnerSwiper.autoplay.stop();
        }
      }

      if ("IntersectionObserver" in window) {
        var carouselObserver = new IntersectionObserver(
          function (entries) {
            isCarouselVisible = entries[0].isIntersecting;
            updateCarouselMotion();
          },
          { rootMargin: "80px 0px", threshold: 0.05 },
        );

        carouselObserver.observe(slider);
      } else {
        isCarouselVisible = true;
      }

      window.addEventListener(
        "scroll",
        function () {
          if (!isPageScrolling) {
            isPageScrolling = true;
            updateCarouselMotion();
          }

          window.clearTimeout(scrollTimer);
          scrollTimer = window.setTimeout(function () {
            isPageScrolling = false;
            updateCarouselMotion();
          }, 160);
        },
        { passive: true },
      );

      document.addEventListener("visibilitychange", updateCarouselMotion);
      updateCarouselMotion();
    });
  }
})();
